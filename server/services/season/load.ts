import { and, asc, eq, gte, lte } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { localTodayIso } from '../../utils/date-tz'
import { mergePlanSessions, sessionOverrideKey } from '../../utils/plan-merge'
import { addDays, isoDate, parseISO } from '../plan/date'
import { FITNESS_SEED_LOOKBACK_DAYS, fitnessInputsFromRows, hasFitnessAnchors, loadColdStartSeed } from '../insights/fitness'
import { READINESS_HISTORY_DAYS } from '~~/shared/readiness'
import type { Activity } from '../sync/normalize'
import { buildSeason, resolveRaces, seasonWindow, type SeasonActivityInput } from './build'
import type { SeasonResponse } from './types'

/**
 * DB loader for the Season river: resolves the window first (plan + races),
 * then fetches only what that window needs and hands it to the pure builder.
 */
export async function loadSeason(userId: string): Promise<SeasonResponse> {
  const db = useDb()
  const [cfg, plan, raceRows] = await Promise.all([
    db.query.intervalsIcuConfig.findFirst({
      where: eq(schema.intervalsIcuConfig.userId, userId),
      columns: { timezone: true },
    }),
    db.query.trainingPlans.findFirst({
      where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
    }),
    db.query.races.findMany({ where: eq(schema.races.userId, userId) }),
  ])
  const today = localTodayIso(cfg?.timezone)

  const [planRaceRows, weekRows, sessionRows, overrideRows, moveRows, logRows, matchRows] = plan
    ? await Promise.all([
        db.query.planRaces.findMany({ where: eq(schema.planRaces.planId, plan.id) }),
        db.query.planWeeks.findMany({
          where: eq(schema.planWeeks.planId, plan.id),
          orderBy: [asc(schema.planWeeks.weekNumber)],
        }),
        db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, plan.id) }),
        db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, plan.id) }),
        db.query.sessionScheduleOverrides.findMany({
          where: eq(schema.sessionScheduleOverrides.planId, plan.id),
        }),
        db.query.sessionLogs.findMany({
          where: and(eq(schema.sessionLogs.userId, userId), eq(schema.sessionLogs.planId, plan.id)),
        }),
        db.query.reconciliationMatches.findMany({
          where: and(
            eq(schema.reconciliationMatches.userId, userId),
            eq(schema.reconciliationMatches.planId, plan.id),
          ),
        }),
      ])
    : [[], [], [], [], [], [], []]

  const planInput = plan
    ? { id: plan.id, name: plan.name, startDate: plan.startDate, endDate: plan.endDate }
    : null
  const raceInput = raceRows.map((r) => ({
    id: r.id,
    name: r.name,
    raceDate: r.raceDate,
    distance: r.distance,
  }))
  const { target } = resolveRaces(raceInput, planRaceRows, today)
  const { start } = seasonWindow({ today, plan: planInput, target })
  const activityFrom = isoDate(addDays(parseISO(start), -FITNESS_SEED_LOOKBACK_DAYS))
  const wellnessFrom = isoDate(addDays(parseISO(start), -READINESS_HISTORY_DAYS))

  const [activityRows, wellnessRows] = await Promise.all([
    db.query.intervalsIcuWorkouts.findMany({
      where: and(
        userLiveWorkouts(userId),
        gte(schema.intervalsIcuWorkouts.workoutDate, activityFrom),
        lte(schema.intervalsIcuWorkouts.workoutDate, today),
      ),
      orderBy: [asc(schema.intervalsIcuWorkouts.workoutDate)],
    }),
    db.query.intervalsIcuWellness.findMany({
      where: and(
        eq(schema.intervalsIcuWellness.userId, userId),
        gte(schema.intervalsIcuWellness.entryDate, wellnessFrom),
        lte(schema.intervalsIcuWellness.entryDate, today),
      ),
      orderBy: [asc(schema.intervalsIcuWellness.entryDate)],
    }),
  ])

  const merged = mergePlanSessions(sessionRows, overrideRows, moveRows)

  const logs = new Map<string, 'completed' | 'skipped'>()
  for (const l of logRows) {
    if (l.completed || l.skipped)
      logs.set(sessionOverrideKey(l.sessionKey, l.weekNumber), l.completed ? 'completed' : 'skipped')
  }
  // Reconciliation keys are `${sessionKey}_${weekNumber}`; re-key to `key:week`.
  const reconToKey = new Map<string, string>()
  for (const s of sessionRows)
    reconToKey.set(`${s.sessionKey}_${s.weekNumber}`, sessionOverrideKey(s.sessionKey, s.weekNumber))
  const matches = new Map<string, string>()
  for (const m of matchRows) {
    const key = reconToKey.get(m.sessionKey)
    if (key && m.primaryWorkoutId) matches.set(key, m.primaryWorkoutId)
  }

  const activities: SeasonActivityInput[] = activityRows.map((r) => {
    const a = r.payload as unknown as Partial<Activity>
    return {
      externalId: r.externalId,
      date: a.date ?? r.workoutDate ?? '',
      sport: a.sport ?? r.sportType ?? 'other',
      title: a.title ?? null,
      durationSec: a.durationSec ?? null,
      distanceM: a.distanceM ?? null,
      trainingLoad: a.trainingLoad ?? null,
      ctl: a.ctl ?? null,
      atl: a.atl ?? null,
    }
  })

  const wellness = wellnessRows.map((w) => ({ date: w.entryDate, payload: w.payload }))
  const fitnessSeed = hasFitnessAnchors(fitnessInputsFromRows(activities.map((a) => ({ ...a, trainingLoad: a.trainingLoad ?? null, ctl: a.ctl ?? null, atl: a.atl ?? null })), wellness))
    ? null
    : await loadColdStartSeed(userId, activityFrom)

  return buildSeason({
    today,
    plan: planInput,
    planWeeks: weekRows.map((w) => ({ weekNumber: w.weekNumber, phase: w.phase, targetLoad: w.targetLoad })),
    planned: merged.map((s) => ({
      sessionKey: s.sessionKey,
      weekNumber: s.weekNumber,
      scheduledDate: s.scheduledDate,
      type: s.type,
      title: s.title,
      durationMin: s.durationMin,
    })),
    logs,
    matches,
    races: raceInput,
    planRaces: planRaceRows,
    activities,
    wellness,
    fitnessSeed,
  })
}
