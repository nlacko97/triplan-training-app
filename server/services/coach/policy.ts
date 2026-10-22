import type { CoachAction, CoachActionPolicy, PolicyRiskLevel } from '~~/shared/schemas/coach'
import type { SessionTarget } from '~~/shared/schemas/plan'
import {
  RACE_WEEK_FORBIDS_ADD,
  WEEKLY_DELTA_REVIEW_THRESHOLD_MIN,
  WEEK_LOAD_INCREASE_CAP,
  checkLongSessionGrowth,
  checkWeekLoad,
  detectStackingFromDates,
  durationCapViolation,
  isHighIntensity,
  sumDurations,
} from '~~/shared/planRules'
import { parseISO } from '../plan/date'
import type { PlanSlice, PlanSliceSession, PlanSliceWeek } from './types'

/**
 * Policy engine — simulates the proposed batch against a deep-cloned slice and
 * decides per action whether to approve, warn, or reject.
 *
 * Design notes vs. v2 (`new-design/server/plan-policy-engine.js`):
 *   - Race weeks are computed from the slice (`slice.raceWeeks`) not a
 *     hardcoded `[9, 19, 32]`.
 *   - Caps are read from `planWeeks.phase` so the same engine works for any
 *     plan length / shape.
 *   - The data-only rules (intensity classification, stacking, caps) live in
 *     shared/planRules.ts so the week-board composer and the move endpoint
 *     enforce exactly the same thresholds.
 *   - Brick consistency is recomputed in apply, not here — we don't want the
 *     engine to silently rewrite the model's numbers; we just check them.
 *   - Approvals/rejections are deterministic, so the UI can render the verdict
 *     immediately from the persisted `policy_evaluation` jsonb.
 */

export type PolicyEvaluation = {
  actionResults: CoachActionPolicy[]
  summary: {
    total: number
    approved: number
    rejected: number
    low: number
    medium: number
    high: number
    requiresConfirmation: boolean
    hasRejections: boolean
  }
}

/* ─────────────────────────── Public entrypoint ────────────────────────── */

export function evaluateActions(actions: CoachAction[], slice: PlanSlice): PolicyEvaluation {
  // Deep-clone only the touched weeks so we can simulate without mutating the
  // shared slice. We need a clone because each action mutates the next action's
  // baseline (consistent with how they'd apply sequentially).
  const simSlice: PlanSlice = {
    ...slice,
    weeks: slice.weeks.map((w) => cloneWeek(w)),
  }

  const actionResults: CoachActionPolicy[] = actions.map((action, idx) =>
    evaluateOne(action, idx, simSlice, slice),
  )

  const counts = actionResults.reduce(
    (acc, r) => {
      acc.total += 1
      if (r.status === 'rejected') acc.rejected += 1
      else acc.approved += 1
      if (r.riskLevel === 'low') acc.low += 1
      else if (r.riskLevel === 'medium') acc.medium += 1
      else acc.high += 1
      return acc
    },
    { total: 0, approved: 0, rejected: 0, low: 0, medium: 0, high: 0 },
  )

  return {
    actionResults,
    summary: {
      ...counts,
      requiresConfirmation: counts.medium + counts.high > 0,
      hasRejections: counts.rejected > 0,
    },
  }
}

function evaluateOne(
  action: CoachAction,
  index: number,
  simSlice: PlanSlice,
  originalSlice: PlanSlice,
): CoachActionPolicy {
  const violations: string[] = []
  const warnings: string[] = []
  const evidence: string[] = []

  const weekNumber = getActionWeekNumber(action, originalSlice)
  if (!weekNumber) {
    violations.push('Action references a session that is not in the active plan.')
    return finalize(violations, warnings, evidence)
  }

  const simWeek = simSlice.weeks.find((w) => w.weekNumber === weekNumber) ?? null
  const baselineWeek = originalSlice.weeks.find((w) => w.weekNumber === weekNumber) ?? null
  if (!simWeek || !baselineWeek) {
    violations.push(`Week ${weekNumber} is not part of the active plan.`)
    return finalize(violations, warnings, evidence)
  }

  const isRaceWeek = simWeek.isRaceWeek
  const beforeTotal = sumDurations(simWeek.sessions)
  // Snapshot the HIT date list NOW, before any mutation — references would
  // otherwise drift when applyActionToSimWeek mutates sessions in place.
  const beforeHiDates = simWeek.sessions.filter(isHighIntensity).map((s) => s.scheduledDate)
  evidence.push(`week_${weekNumber}_before_min=${beforeTotal}`)

  /* Action-specific structural checks BEFORE mutating sim */
  if (action.type === 'add_session') {
    if (RACE_WEEK_FORBIDS_ADD && isRaceWeek) {
      violations.push(`Race week ${weekNumber} does not accept new sessions.`)
    }
    const capIssue = durationCapViolation(action.sessionType, action.durationMin ?? 0)
    if (capIssue) violations.push(capIssue)
  }

  if (action.type === 'delete_session') {
    const target = findSessionById(originalSlice, action.sessionId)
    if (!target) {
      violations.push('Cannot delete: session not found.')
    }
    // Plan-generated sessions are removable too: apply.ts soft-deletes them via
    // a `deleted` override (reversible), so the periodisation can be restored.
    // Deleting only ever reduces weekly load, so the load/stacking caps below
    // can never be tripped by a delete.
  }

  if (action.type === 'update_session' || action.type === 'move_session') {
    const target = findSessionById(originalSlice, action.sessionId)
    if (!target) violations.push('Cannot edit: session not found.')
  }

  if (action.type === 'move_session') {
    const target = findSessionById(originalSlice, action.sessionId)
    if (target) {
      const wStart = parseISO(baselineWeek.weekStartDate)
      const newDate = parseISO(action.newDate)
      const dayOffset = Math.floor((newDate.getTime() - wStart.getTime()) / 86_400_000)
      if (dayOffset < 0 || dayOffset > 6) {
        violations.push(
          `Moves must stay within the same week. ${action.newDate} is outside week ${weekNumber}.`,
        )
      }
    }
  }

  if (action.type === 'update_session') {
    const target = findSessionById(originalSlice, action.sessionId)
    if (target) {
      const nextType = action.changes.type ?? target.type
      const nextDuration = action.changes.durationMin ?? target.durationMin ?? 0
      const beforeDuration = target.durationMin ?? 0
      const capIssue = durationCapViolation(nextType, nextDuration, beforeDuration)
      if (capIssue) violations.push(capIssue)
    }
  }

  /* If any structural violation, don't mutate the simulation — skip the rest */
  if (violations.length) return finalize(violations, warnings, evidence)

  /* Apply to sim and re-check holistic constraints */
  applyActionToSimWeek(simWeek, action, index, originalSlice)
  const afterTotal = sumDurations(simWeek.sessions)
  const afterHiDates = simWeek.sessions.filter(isHighIntensity).map((s) => s.scheduledDate)
  const delta = afterTotal - beforeTotal
  evidence.push(`week_${weekNumber}_after_min=${afterTotal}`)
  evidence.push(`week_${weekNumber}_delta_min=${delta}`)

  /* Race-week duration delta cap + phase load cap (delta vs. baseline) */
  const phaseCap = WEEK_LOAD_INCREASE_CAP[simWeek.phase]
  const baselineTotal = sumDurations(baselineWeek.sessions)
  const loadCheck = checkWeekLoad({
    weekNumber,
    phase: simWeek.phase,
    isRaceWeek,
    baselineMin: baselineTotal,
    beforeMin: beforeTotal,
    afterMin: afterTotal,
  })
  if (loadCheck.raceWeekExceeded) violations.push(loadCheck.raceWeekExceeded)
  evidence.push(
    `phase=${simWeek.phase} cap=${(phaseCap * 100).toFixed(0)}% allowed=${Math.round(loadCheck.allowed)}m`,
  )
  if (loadCheck.phaseCapExceeded) violations.push(loadCheck.phaseCapExceeded)

  /* Stacking */
  const stackingIssues = detectStackingFromDates(beforeHiDates, afterHiDates)
  for (const issue of stackingIssues) violations.push(issue)

  /* Long-run / long-bike caps vs baseline */
  for (const issue of checkLongSessionGrowth(weekNumber, baselineWeek.sessions, simWeek.sessions)) {
    violations.push(issue)
  }

  /* Soft warnings */
  if (delta >= WEEKLY_DELTA_REVIEW_THRESHOLD_MIN) {
    warnings.push(`Weekly load grows by ${Math.round(delta)}m — confirm readiness before applying.`)
  }
  if (isRaceWeek && action.type === 'move_session') {
    warnings.push(`Race week move — confirm this does not disturb taper freshness.`)
  }

  /* If violations appeared in this pass, ROLLBACK the simulated change so the
     next action evaluates against pre-rejected state. */
  if (violations.length) {
    rollbackWeek(simWeek, baselineWeek)
  }

  return finalize(violations, warnings, evidence)
}

/* ─────────────────────────── Simulation helpers ───────────────────────── */

function applyActionToSimWeek(
  simWeek: PlanSliceWeek,
  action: CoachAction,
  index: number,
  originalSlice: PlanSlice,
): void {
  if (action.type === 'move_session') {
    const s = simWeek.sessions.find((x) => x.id === action.sessionId)
    if (s) {
      s.scheduledDate = action.newDate
      const d = parseISO(action.newDate)
      const js = d.getUTCDay()
      s.dayOfWeek = js === 0 ? 7 : js
      simWeek.sessions.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    }
    return
  }

  if (action.type === 'update_session') {
    const s = simWeek.sessions.find((x) => x.id === action.sessionId)
    if (!s) return
    if (action.changes.type) s.type = action.changes.type
    if (action.changes.title) s.title = action.changes.title
    if ('description' in action.changes) s.description = action.changes.description ?? null
    if ('durationMin' in action.changes) s.durationMin = action.changes.durationMin ?? null
    if (action.changes.target) s.target = action.changes.target as SessionTarget
    s.overridden = s.source === 'plan' ? true : s.overridden
    return
  }

  if (action.type === 'add_session') {
    const start = parseISO(simWeek.weekStartDate)
    const offset = action.dayOfWeek - 1
    const scheduledDate = isoDateAdd(start, offset)
    simWeek.sessions.push({
      id: -1 - index, // placeholder; never persisted
      sessionKey: `sim_w${simWeek.weekNumber}_d${action.dayOfWeek}_${index}`,
      weekNumber: simWeek.weekNumber,
      dayOfWeek: action.dayOfWeek,
      scheduledDate,
      type: action.sessionType,
      title: action.title,
      description: action.description ?? null,
      durationMin: action.durationMin ?? null,
      target: (action.target ?? {}) as SessionTarget,
      source: 'custom',
      overridden: false,
      baselineDurationMin: null,
    })
    simWeek.sessions.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    return
  }

  if (action.type === 'delete_session') {
    const idx = simWeek.sessions.findIndex((x) => x.id === action.sessionId)
    if (idx >= 0) simWeek.sessions.splice(idx, 1)
    return
  }

  if (action.type === 'reset_session') {
    const s = simWeek.sessions.find((x) => x.id === action.sessionId)
    if (s && s.source === 'plan') {
      // Restore from the original (pre-override) baseline by re-cloning the
      // matching session from the original slice's baseline fields.
      const baseline = findSessionById(originalSlice, action.sessionId)
      if (baseline) {
        s.durationMin = baseline.baselineDurationMin ?? baseline.durationMin
        s.overridden = false
        // Title/type/target reset is best-effort — the policy engine doesn't
        // know the AI baseline title past the durationMin column. apply.ts
        // does the real reset by clearing custom_workouts row.
      }
    }
    return
  }
}

function rollbackWeek(simWeek: PlanSliceWeek, baseline: PlanSliceWeek) {
  simWeek.sessions = baseline.sessions.map((s) => ({ ...s }))
}

function cloneWeek(w: PlanSliceWeek): PlanSliceWeek {
  return { ...w, sessions: w.sessions.map((s) => ({ ...s, target: { ...s.target } })) }
}

function getActionWeekNumber(action: CoachAction, slice: PlanSlice): number | null {
  if (action.type === 'add_session') return action.weekNumber
  const target = findSessionById(slice, action.sessionId)
  return target?.weekNumber ?? null
}

function findSessionById(slice: PlanSlice, sessionId: number): PlanSliceSession | null {
  for (const w of slice.weeks) {
    const hit = w.sessions.find((s) => s.id === sessionId)
    if (hit) return hit
  }
  return null
}

function finalize(violations: string[], warnings: string[], evidence: string[]): CoachActionPolicy {
  const status = violations.length ? 'rejected' : 'approved'
  const riskLevel: PolicyRiskLevel = violations.length ? 'high' : warnings.length ? 'medium' : 'low'
  return { status, riskLevel, violations, warnings, evidence: evidence.slice(0, 16) }
}

function isoDateAdd(d: Date, days: number): string {
  const out = new Date(d.getTime())
  out.setUTCDate(out.getUTCDate() + days)
  return out.toISOString().slice(0, 10)
}
