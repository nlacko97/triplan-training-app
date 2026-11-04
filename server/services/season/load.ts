import { raceDistanceLabel } from '~~/shared/schemas/race'
import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { mergePlanSessions } from '../../utils/plan-merge'
import { addDays, isoDate, parseISO } from '../plan/date'
import { FITNESS_SEED_LOOKBACK_DAYS, fitnessInputsFromRows, hasFitnessAnchors, loadColdStartSeed } from '../insights/fitness'
import { READINESS_HISTORY_DAYS } from '~~/shared/readiness'
import type { Activity } from '../sync/normalize'
import { buildSeason, planSegments, plannedKey, resolveRaces, seasonWindow, type SeasonActivityInput } from './build'
import type { SeasonResponse } from './types'

/**
 * DB loader for the Season river: resolves the window first (plan + races),
 * then fetches only what that window needs and hands it to the pure builder.
 */
export type LoadSeasonOptions = {
  /** Days of history to show (default 12 weeks). */
  historyDays?: number
  /** Race the user picked; may be a past race. */
  raceId?: number | null
}

const P = schema.intervalsIcuWorkouts.payload

export async function loadSeason(userId: string, opts: LoadSeasonOptions = {}): Promise<SeasonResponse> {
  const db = useDb()
  const [today, allPlans, raceRows] = await Promise.all([
    loadAthleteToday(userId, db),
    db.query.trainingPlans.findMany({ where: eq(schema.trainingPlans.userId, userId) }),
    db.query.races.findMany({ where: eq(schema.races.userId, userId) }),
  ])

  const plan = allPlans.find((p) => p.status === 'active') ?? null
  // Archived plans overlap (regenerated versions of one season) — keep each
  // only until the next plan took over.
  const stamp = (p: (typeof allPlans)[number]) => ({
    id: p.id,
    startDate: p.startDate,
    endDate: p.endDate,
    createdAt: p.createdAt.getTime(),
  })
  const past = planSegments(
    allPlans.filter((p) => p.status === 'archived').map((p) => ({ ...stamp(p), name: p.name })),
    allPlans.map(stamp),
  )
  const planIds = [...(plan ? [plan.id] : []), ...past.map((p) => p.id)]

  const [planRaceRows, weekRows, sessionRows, overrideRows, moveRows, logRows, matchRows] = planIds.length
    ? await Promise.all([
        db.query.planRaces.findMany({ where: inArray(schema.planRaces.planId, planIds) }),
        db.query.planWeeks.findMany({
          where: inArray(schema.planWeeks.planId, planIds),
          orderBy: [asc(schema.planWeeks.weekNumber)],
        }),
        db.query.planSessions.findMany({ where: inArray(schema.planSessions.planId, planIds) }),
        db.query.customWorkouts.findMany({ where: inArray(schema.customWorkouts.planId, planIds) }),
        db.query.sessionScheduleOverrides.findMany({
          where: inArray(schema.sessionScheduleOverrides.planId, planIds),
        }),
        db.query.sessionLogs.findMany({
          where: and(eq(schema.sessionLogs.userId, userId), inArray(schema.sessionLogs.planId, planIds)),
        }),
        db.query.reconciliationMatches.findMany({
          where: and(
            eq(schema.reconciliationMatches.userId, userId),
            inArray(schema.reconciliationMatches.planId, planIds),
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
    distance: raceDistanceLabel(r.distance, r.customDistances),
  }))
  const activePlanRaces = planRaceRows.filter((r) => r.planId === plan?.id)
  // Newest archived plan wins when a race is prioritised differently across versions.
  const createdAt = new Map(allPlans.map((p) => [p.id, p.createdAt.getTime()]))
  const pastPlanRaces = planRaceRows
    .filter((r) => r.planId !== plan?.id)
    .sort((a, b) => (createdAt.get(a.planId) ?? 0) - (createdAt.get(b.planId) ?? 0))
    .map((r) => ({ raceId: r.raceId, priority: r.priority })) // oldest → newest: resolveRaces keeps the last
  const { target, selected } = resolveRaces(raceInput, activePlanRaces, today, { selectedId: opts.raceId })
  const { start } = seasonWindow({ today, plan: planInput, target, historyDays: opts.historyDays, selected })
  const activityFrom = isoDate(addDays(parseISO(start), -FITNESS_SEED_LOOKBACK_DAYS))
  const wellnessFrom = isoDate(addDays(parseISO(start), -READINESS_HISTORY_DAYS))

  const [activityRows, wellnessRows] = await Promise.all([
    // Up to three years of activities: pull the handful of fields the river needs, not each full payload + raw JSON.
    db
      .select({
        externalId: schema.intervalsIcuWorkouts.externalId,
        workoutDate: schema.intervalsIcuWorkouts.workoutDate,
        sportType: schema.intervalsIcuWorkouts.sportType,
        payload: sql<Partial<Activity>>`jsonb_build_object(
          'date', ${P}->'date', 'sport', ${P}->'sport', 'title', ${P}->'title',
          'durationSec', ${P}->'durationSec', 'distanceM', ${P}->'distanceM',
          'trainingLoad', ${P}->'trainingLoad', 'ctl', ${P}->'ctl', 'atl', ${P}->'atl')`,
      })
      .from(schema.intervalsIcuWorkouts)
      .where(
        and(
          userLiveWorkouts(userId),
          gte(schema.intervalsIcuWorkouts.workoutDate, activityFrom),
          lte(schema.intervalsIcuWorkouts.workoutDate, today),
        ),
      )
      .orderBy(asc(schema.intervalsIcuWorkouts.workoutDate)),
    db.query.intervalsIcuWellness.findMany({
      where: and(
        eq(schema.intervalsIcuWellness.userId, userId),
        gte(schema.intervalsIcuWellness.entryDate, wellnessFrom),
        lte(schema.intervalsIcuWellness.entryDate, today),
      ),
      orderBy: [asc(schema.intervalsIcuWellness.entryDate)],
    }),
  ])

  // Effective sessions per plan; archived plans stop where the next plan took over.
  const pastEnd = new Map(past.map((p) => [p.id, p.endDate]))
  const namespace = (id: number) => (id === plan?.id ? undefined : id)
  const merged = planIds.flatMap((id) =>
    mergePlanSessions(
      sessionRows.filter((r) => r.planId === id),
      overrideRows.filter((r) => r.planId === id),
      moveRows.filter((r) => r.planId === id),
    )
      .filter((s) => id === plan?.id || s.scheduledDate <= (pastEnd.get(id) ?? ''))
      .map((s) => ({ ...s, planId: namespace(id) })),
  )

  const logs = new Map<string, 'completed' | 'skipped'>()
  for (const l of logRows) {
    if (l.planId !== null && (l.completed || l.skipped))
      logs.set(plannedKey({ planId: namespace(l.planId), sessionKey: l.sessionKey, weekNumber: l.weekNumber }), l.completed ? 'completed' : 'skipped')
  }
  // Reconciliation keys are `${sessionKey}_${weekNumber}` per plan; re-key to the season key.
  const reconToKey = new Map<string, string>()
  for (const s of sessionRows)
    reconToKey.set(`${s.planId}|${s.sessionKey}_${s.weekNumber}`, plannedKey({ planId: namespace(s.planId), sessionKey: s.sessionKey, weekNumber: s.weekNumber }))
  const matches = new Map<string, string>()
  for (const m of matchRows) {
    const key = reconToKey.get(`${m.planId}|${m.sessionKey}`)
    if (key && m.primaryWorkoutId) matches.set(key, m.primaryWorkoutId)
  }

  const activities: SeasonActivityInput[] = activityRows.map((r) => {
    const a = r.payload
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
    planWeeks: weekRows
      .filter((w) => w.planId === plan?.id)
      .map((w) => ({ weekNumber: w.weekNumber, phase: w.phase, targetLoad: w.targetLoad })),
    pastPlans: past.map((p) => ({
      plan: { id: p.id, name: p.name, startDate: p.startDate, endDate: p.endDate },
      weeks: weekRows
        .filter((w) => w.planId === p.id)
        .map((w) => ({ weekNumber: w.weekNumber, phase: w.phase, targetLoad: w.targetLoad })),
    })),
    planned: merged.map((s) => ({
      planId: s.planId,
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
    planRaces: activePlanRaces,
    pastPlanRaces,
    selectedRaceId: opts.raceId,
    historyDays: opts.historyDays,
    activities,
    wellness,
    fitnessSeed,
  })
}
