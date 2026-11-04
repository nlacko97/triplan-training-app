import { raceDistanceLabel } from '~~/shared/schemas/race'
import { and, asc, eq, inArray, like } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import type {
  ApiMatchWorkout,
  ApiPlan,
  ApiPlanRace,
  ApiPlanSession,
  ApiPlanWeek,
  ApiSessionLogEntry,
  ApiSessionMatch,
  ApiWeeklyCheckinEntry,
  MatchStatus,
  PlanPhase,
  PlanSessionType,
  RacePriority,
  SessionTarget,
} from '~~/shared/schemas/plan'
import { sessionLogKey } from '~~/shared/schemas/plan'
import type { Activity } from '../../services/sync/normalize'
import { addDays, isoDate, parseISO } from '../../services/plan/date'
import { buildIntervalsEvent, eventContentHash, pushExternalId } from '../../services/sync/workoutPush'

/** Flatten a synced workout (normalized Activity payload) to the minimal shape
 *  the plan UI renders for a reconciliation match. */
function toMatchWorkout(a: Activity | null | undefined): ApiMatchWorkout | null {
  if (!a) return null
  return {
    externalId: a.externalId,
    sport: a.sport,
    title: a.title ?? null,
    date: a.date,
    durationMin: a.durationSec != null ? Math.round(a.durationSec / 60) : null,
    distanceKm: a.distanceM != null ? Math.round(a.distanceM / 100) / 10 : null,
    avgHr: a.avgHr ?? null,
    avgPower: a.avgPower ?? null,
    trainingLoad: a.trainingLoad ?? null,
    rpe: a.perceivedExertion ?? null,
  }
}

function jsDayToIso(scheduledIso: string): number {
  const js = new Date(`${scheduledIso}T00:00:00Z`).getUTCDay()
  return js === 0 ? 7 : js
}

/**
 * Returns the user's active plan with weeks, sessions, race anchors, completion
 * logs, weekly check-ins, and applied custom-workout overrides. `null` when no
 * active plan exists.
 *
 * Override application happens here so the UI never sees the AI-generated
 * payload when the user has explicitly edited a session — overridden fields
 * win, and the session is tagged `overridden: true` so the UI can show that.
 */
export default defineEventHandler(async (event): Promise<{ plan: ApiPlan | null }> => {
  const user = requireAuth(event)
  const db = useDb()

  const plan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, user.id), eq(schema.trainingPlans.status, 'active')),
  })
  if (!plan) return { plan: null }

  const [
    weekRows,
    sessionRows,
    planRaceRows,
    overrideRows,
    scheduleRows,
    logRows,
    checkinRows,
    matchRows,
  ] = await Promise.all([
    db.query.planWeeks.findMany({
      where: eq(schema.planWeeks.planId, plan.id),
      orderBy: [asc(schema.planWeeks.weekNumber)],
    }),
    db.query.planSessions.findMany({
      where: eq(schema.planSessions.planId, plan.id),
      orderBy: [asc(schema.planSessions.scheduledDate)],
    }),
    db.query.planRaces.findMany({
      where: eq(schema.planRaces.planId, plan.id),
    }),
    db.query.customWorkouts.findMany({
      where: eq(schema.customWorkouts.planId, plan.id),
    }),
    // Phase 5: coach `move_session` writes here. Merging lets the UI see the
    // new date without having to refetch through a separate API.
    db.query.sessionScheduleOverrides.findMany({
      where: eq(schema.sessionScheduleOverrides.planId, plan.id),
    }),
    db.query.sessionLogs.findMany({
      where: and(eq(schema.sessionLogs.userId, user.id), eq(schema.sessionLogs.planId, plan.id)),
    }),
    db.query.weeklyCheckins.findMany({
      where: and(
        eq(schema.weeklyCheckins.userId, user.id),
        eq(schema.weeklyCheckins.planId, plan.id),
      ),
    }),
    // Reconciliation is scoped to THIS plan so stale matches from archived
    // plans never reach the UI (the bare /api/reconcile read isn't scoped).
    db.query.reconciliationMatches.findMany({
      where: and(
        eq(schema.reconciliationMatches.userId, user.id),
        eq(schema.reconciliationMatches.planId, plan.id),
      ),
    }),
  ])

  const raceIds = planRaceRows.map((r) => r.raceId)
  const raceRows = raceIds.length
    ? await db.query.races.findMany({
        where: eq(schema.races.userId, user.id),
      })
    : []
  const racesById = new Map(raceRows.map((r) => [r.id, r]))

  const races: ApiPlanRace[] = []
  for (const pr of planRaceRows) {
    const r = racesById.get(pr.raceId)
    if (!r) continue
    races.push({
      raceId: r.id,
      priority: pr.priority as RacePriority,
      name: r.name,
      distance: raceDistanceLabel(r.distance, r.customDistances),
      raceDate: r.raceDate,
    })
  }
  races.sort((a, b) => a.raceDate.localeCompare(b.raceDate))

  const startDate = parseISO(plan.startDate)
  const weeks: ApiPlanWeek[] = weekRows.map((w) => ({
    weekNumber: w.weekNumber,
    phase: w.phase as PlanPhase,
    // plan_weeks.target_load holds MINUTES (generator writes hoursTarget * 60),
    // not TSS — expose it only under the unit-bearing name.
    targetMinutes: w.targetLoad,
    focus: w.focus,
    notes: w.notes,
    weekStartDate: isoDate(addDays(startDate, (w.weekNumber - 1) * 7)),
  }))

  // Index overrides by (sessionKey, weekNumber) so we can paint each session row.
  const overrideByKey = new Map<string, Record<string, unknown>>()
  for (const o of overrideRows) {
    overrideByKey.set(`${o.sessionKey}:${o.weekNumber}`, o.payload as Record<string, unknown>)
  }
  const moveByKey = new Map<string, string>()
  for (const s of scheduleRows) {
    moveByKey.set(`${s.sessionKey}:${s.weekNumber}`, s.newDate)
  }

  const sessions: ApiPlanSession[] = sessionRows
    // Coach `delete_session` soft-deletes plan rows via a `deleted` override
    // flag — drop them so the plan UI reflects the removal.
    .filter((s) => overrideByKey.get(`${s.sessionKey}:${s.weekNumber}`)?.deleted !== true)
    .map((s) => {
      const override = overrideByKey.get(`${s.sessionKey}:${s.weekNumber}`)
      const moveDate = moveByKey.get(`${s.sessionKey}:${s.weekNumber}`)
      const target = (s.target ?? {}) as SessionTarget
      const merged = override
        ? {
            type: (override.type as PlanSessionType) ?? (s.type as PlanSessionType),
            title: typeof override.title === 'string' ? override.title : s.title,
            description:
              'description' in override
                ? ((override.description as string | null | undefined) ?? null)
                : s.description,
            durationMin:
              'durationMin' in override
                ? ((override.durationMin as number | null | undefined) ?? null)
                : s.durationMin,
            target: ((override.target as SessionTarget) ?? target) as SessionTarget,
          }
        : null

      // Apply schedule moves (coach `move_session`) — plan rows only; custom
      // rows update their own scheduledDate in-place.
      const scheduledDate = s.source === 'plan' && moveDate ? moveDate : s.scheduledDate
      const dayOfWeek = scheduledDate !== s.scheduledDate ? jsDayToIso(scheduledDate) : s.dayOfWeek

      return {
        id: s.id,
        weekNumber: s.weekNumber,
        dayOfWeek,
        sessionKey: s.sessionKey,
        type: merged?.type ?? (s.type as PlanSessionType),
        title: merged?.title ?? s.title,
        description: merged?.description ?? s.description,
        durationMin: merged?.durationMin ?? s.durationMin,
        target: merged?.target ?? target,
        scheduledDate,
        source: s.source as 'plan' | 'custom',
        overridden: (Boolean(merged) || Boolean(moveDate)) && s.source === 'plan',
      }
    })

  // Resort once after move overrides so the API order matches reality.
  sessions.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))

  // intervals.icu push status: compare what was last sent with what the
  // session would send now.
  const pushRows = await db
    .select()
    .from(schema.workoutPushes)
    .where(and(eq(schema.workoutPushes.userId, user.id), like(schema.workoutPushes.externalId, `triplan-${plan.id}-%`)))
  if (pushRows.length) {
    const byExt = new Map(pushRows.map((r) => [r.externalId, r]))
    for (const s of sessions) {
      const externalId = pushExternalId(plan.id, s.weekNumber, s.sessionKey)
      const row = byExt.get(externalId)
      if (!row) continue
      let stale = true
      try {
        stale = eventContentHash(buildIntervalsEvent(s, { externalId })) !== row.contentHash
      } catch {
        // No longer pushable (e.g. now a rest day): counts as changed.
      }
      s.push = { pushedAt: row.pushedAt.toISOString(), stale, parseMismatch: row.parseDiffs.length > 0 }
    }
  }

  const logs: Record<string, ApiSessionLogEntry> = {}
  for (const l of logRows) {
    logs[sessionLogKey(l.sessionKey, l.weekNumber)] = {
      sessionKey: l.sessionKey,
      weekNumber: l.weekNumber,
      status: l.completed ? 'completed' : 'skipped',
      actualDurationMin: l.actualDurationMin,
      rpe: l.rpe,
      notes: l.notes,
      updatedAt: l.updatedAt.toISOString(),
    }
  }

  const checkins: Record<string, ApiWeeklyCheckinEntry> = {}
  for (const c of checkinRows) {
    checkins[String(c.weekNumber)] = {
      weekNumber: c.weekNumber,
      sleep: c.sleep,
      soreness: c.soreness,
      motivation: c.motivation,
      comments: c.comments,
      checkinAt: c.checkinAt.toISOString(),
    }
  }

  // ─── Reconciliation: join each match back to its planned session + the
  // actual synced workout(s) that fulfilled it. The match row's `sessionKey`
  // is `${planSessionKey}_${weekNumber}`; we re-key to the `${key}:${week}`
  // form the UI already uses for logs so a session can look up both in lockstep.
  const reconKeyToLogKey = new Map<string, string>()
  for (const s of sessionRows) {
    reconKeyToLogKey.set(
      `${s.sessionKey}_${s.weekNumber}`,
      sessionLogKey(s.sessionKey, s.weekNumber),
    )
  }

  const referencedWorkoutIds = new Set<string>()
  for (const m of matchRows) {
    if (m.primaryWorkoutId) referencedWorkoutIds.add(m.primaryWorkoutId)
    if (m.secondaryWorkoutId) referencedWorkoutIds.add(m.secondaryWorkoutId)
  }
  const matchedWorkoutRows = referencedWorkoutIds.size
    ? await db.query.intervalsIcuWorkouts.findMany({
        where: and(
          userLiveWorkouts(user.id),
          inArray(schema.intervalsIcuWorkouts.externalId, [...referencedWorkoutIds]),
        ),
      })
    : []
  const workoutByExternalId = new Map<string, Activity>(
    matchedWorkoutRows.map((w) => [w.externalId, w.payload as unknown as Activity]),
  )

  const reconciliation: Record<string, ApiSessionMatch> = {}
  for (const m of matchRows) {
    const logKey = reconKeyToLogKey.get(m.sessionKey)
    if (!logKey) continue // match for a session no longer in the plan
    const primary = toMatchWorkout(
      m.primaryWorkoutId ? workoutByExternalId.get(m.primaryWorkoutId) : null,
    )
    const secondary = toMatchWorkout(
      m.secondaryWorkoutId ? workoutByExternalId.get(m.secondaryWorkoutId) : null,
    )
    // Nothing to surface for a plain unmatched row — absence already means
    // "no synced workout found", so we keep the payload tight.
    if (!primary && m.status !== 'matched_review') continue
    reconciliation[logKey] = {
      sessionKey: m.sessionKey.replace(/_\d+$/, ''),
      weekNumber: m.weekNumber ?? 0,
      status: m.status as MatchStatus,
      confidence: m.confidence != null ? m.confidence / 1000 : null,
      reasonCodes: m.reasonCodes ?? [],
      primary,
      secondary,
    }
  }

  const meta = (plan.generationMeta ?? {}) as Record<string, unknown>
  const summary = typeof meta.summary === 'string' ? meta.summary : null

  return {
    plan: {
      id: plan.id,
      name: plan.name,
      startDate: plan.startDate,
      endDate: plan.endDate,
      weeksCount: plan.weeksCount,
      status: plan.status as 'active' | 'archived',
      generatedBy: plan.generatedBy as 'ai' | 'manual',
      fillMode: plan.generationMeta?.fillMode === 'rolling' ? 'rolling' : 'full',
      createdAt: plan.createdAt.toISOString(),
      summary,
      races,
      weeks,
      sessions,
      logs,
      checkins,
      reconciliation,
    },
  }
})
