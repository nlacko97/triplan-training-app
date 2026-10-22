import { addDays } from './engine'
import { isHardCategory, isKeyCategory } from './classify'
import { MAX_HARD_DAYS_PER_WEEK } from '~~/shared/planRules'
import type { ReflowAction, ReflowItem, ReflowProposal, SessionCategory, SessionOutcome } from './types'

/**
 * Pure mid-week reflow. When key sessions earlier in the week were missed,
 * propose where the rest of the week can absorb them:
 *
 *   - move the missed session onto a later day that holds only easy work
 *     (replacing that easy session) or nothing at all;
 *   - never put a hard day next to another hard day (incl. the neighbouring
 *     weeks' boundary days) and never exceed MAX_HARD_DAYS_PER_WEEK;
 *   - never let remaining-week minutes exceed what the week still has budget
 *     for (target − minutes already done);
 *   - if nothing fits, drop the session (a soft-delete the coach apply path
 *     can revert).
 *
 * The output is a list of coach actions (`delete_session` for the replaced
 * easy session, then `move_session`) that the caller validates with the coach
 * policy and applies through the revertible coach_actions path.
 */

export type ReflowInput = {
  planId: number
  weekNumber: number
  weekStartDate: string
  asOf: string
  /** Weekly minutes target (plan_weeks.target_load); null → planned total. */
  targetMin: number | null
  outcomes: SessionOutcome[]
  /** Minutes already done this week (all synced/logged work, incl. extras). */
  actualMinSoFar: number
  /** Hard-day dates in the adjacent weeks (Sun before / Mon after). */
  neighborHardDates: string[]
  /** Synced workouts no session claimed. A missed session whose date + sport
   *  has one is probably done but not yet reconciled, so it is left alone. */
  unclaimed?: Array<{ date: string; sport: string }>
}

const PRIORITY: Partial<Record<SessionCategory, number>> = {
  long: 0,
  brick: 1,
  intensity: 2,
  test: 3,
}

type DayState = { date: string; sessions: SessionOutcome[] }

export function buildReflow(input: ReflowInput): ReflowProposal | null {
  const weekEnd = addDays(input.weekStartDate, 6)
  if (input.asOf < input.weekStartDate || input.asOf > weekEnd) return null

  const missed = input.outcomes
    .filter(
      (o) =>
        o.isKey &&
        o.status === 'missed' &&
        o.date < input.asOf &&
        o.category !== 'race' &&
        // a manual "skipped" log is a decision, not an accident
        o.source !== 'log' &&
        !(input.unclaimed ?? []).some(
          (w) => w.date === o.date && (o.type === 'brick' ? ['bike', 'run'].includes(w.sport) : w.sport === o.type),
        ),
    )
    .sort((a, b) => (PRIORITY[a.category] ?? 9) - (PRIORITY[b.category] ?? 9) || a.date.localeCompare(b.date))
  if (!missed.length) return null

  const remaining = input.outcomes.filter((o) => o.date >= input.asOf && o.status === 'pending')
  const days: DayState[] = []
  for (let d = addDays(input.asOf, 1); d <= weekEnd; d = addDays(d, 1)) {
    days.push({ date: d, sessions: remaining.filter((o) => o.date === d) })
  }

  const plannedTotal = input.outcomes.reduce((t, o) => t + o.plannedMin, 0)
  const capMin = Math.max(0, (input.targetMin ?? plannedTotal) - input.actualMinSoFar)
  const remainingPlannedMin = remaining.reduce((t, o) => t + o.plannedMin, 0)
  let remainingAfter = remainingPlannedMin

  const hardDates = new Set<string>(input.neighborHardDates)
  for (const o of input.outcomes) {
    if (isHardCategory(o.category) && o.status !== 'missed') hardDates.add(o.date)
  }
  const replacedIds = new Set<number>()
  const items: ReflowItem[] = []

  for (const m of missed) {
    const isHard = isHardCategory(m.category)
    let best: { day: DayState; replace: SessionOutcome | null; net: number } | null = null

    for (const day of days) {
      if (day.sessions.some((s) => isKeyCategory(s.category))) continue
      if (isHard) {
        if (hardDates.has(addDays(day.date, -1)) || hardDates.has(addDays(day.date, 1)) || hardDates.has(day.date)) continue
        const weekHard = [...hardDates].filter((d) => d >= input.weekStartDate && d <= weekEnd).length
        if (weekHard + 1 > MAX_HARD_DAYS_PER_WEEK) continue
      }
      const endurance = day.sessions.filter((s) => s.type !== 'strength' && !replacedIds.has(s.sessionId))
      if (endurance.length > 1) continue
      const replace = endurance[0] ?? null
      const net = m.plannedMin - (replace?.plannedMin ?? 0)
      if (remainingAfter + net > capMin) continue
      if (!best || net < best.net) best = { day, replace, net }
    }

    if (best) {
      if (best.replace) replacedIds.add(best.replace.sessionId)
      best.day.sessions = [
        ...best.day.sessions.filter((s) => s.sessionId !== best.replace?.sessionId),
        { ...m, date: best.day.date },
      ]
      remainingAfter += best.net
      if (isHard) hardDates.add(best.day.date)
      items.push({
        kind: 'move',
        sessionId: m.sessionId,
        title: m.title,
        category: m.category,
        durationMin: m.plannedMin,
        fromDate: m.date,
        toDate: best.day.date,
        replaces: best.replace
          ? { sessionId: best.replace.sessionId, title: best.replace.title, durationMin: best.replace.plannedMin || null }
          : null,
        reason: best.replace
          ? `Replaces the easy "${best.replace.title}" so the week stays within its minutes.`
          : 'Lands on a free day with no hard session next to it.',
      })
    } else {
      items.push({
        kind: 'drop',
        sessionId: m.sessionId,
        title: m.title,
        category: m.category,
        durationMin: m.plannedMin,
        fromDate: m.date,
        reason: 'No later day can take it without stacking hard days or going over the week’s minutes.',
      })
    }
  }

  return finalizeProposal(
    {
      planId: input.planId,
      weekNumber: input.weekNumber,
      asOf: input.asOf,
      remainingPlannedMin,
      capMin,
    },
    items,
  )
}

/** Coach actions for a list of reflow items (delete-to-make-room, then move). */
export function actionsOf(items: ReflowItem[]): ReflowAction[] {
  const out: ReflowAction[] = []
  for (const i of items) {
    if (i.kind === 'move') {
      if (i.replaces) {
        out.push({
          type: 'delete_session',
          sessionId: i.replaces.sessionId,
          reason: `Make room for the missed "${i.title}".`,
        })
      }
      out.push({
        type: 'move_session',
        sessionId: i.sessionId,
        newDate: i.toDate,
        reason: `Missed on ${i.fromDate}; moved to a lighter day without stacking hard sessions.`,
      })
    } else {
      out.push({
        type: 'delete_session',
        sessionId: i.sessionId,
        reason: `Missed on ${i.fromDate}; no safe slot left this week.`,
      })
    }
  }
  return out
}

/** Derive actions, totals, summary and signature from the surviving items. */
export function finalizeProposal(
  base: Pick<ReflowProposal, 'planId' | 'weekNumber' | 'asOf' | 'remainingPlannedMin' | 'capMin'>,
  items: ReflowItem[],
): ReflowProposal {
  const moves = items.filter((i) => i.kind === 'move').length
  const drops = items.length - moves
  const net = items.reduce(
    (t, i) => t + (i.kind === 'move' ? i.durationMin - (i.replaces?.durationMin ?? 0) : 0),
    0,
  )
  const summary = [
    moves ? `Move ${moves} missed key session${moves > 1 ? 's' : ''}` : '',
    drops ? `${moves ? 'drop' : 'Drop'} ${drops}` : '',
  ]
    .filter(Boolean)
    .join(', ')
  return {
    ...base,
    signature: signatureOf(base.weekNumber, items),
    items,
    actions: actionsOf(items),
    remainingAfterMin: base.remainingPlannedMin + net,
    summary,
  }
}

export function signatureOf(weekNumber: number, items: ReflowItem[]): string {
  return `w${weekNumber}:` + items
    .map((i) =>
      i.kind === 'move'
        ? `m${i.sessionId}>${i.toDate}${i.replaces ? `x${i.replaces.sessionId}` : ''}`
        : `d${i.sessionId}`,
    )
    .join(';')
}
