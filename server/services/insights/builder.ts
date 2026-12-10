import { and, asc, desc, eq, gte } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { addDays, isoDate, parseISO } from '../plan/date'
import type { Activity } from '../sync/normalize'
import { buildFitnessSeries, fitnessInputsFromRows, hasFitnessAnchors, loadColdStartSeed } from './fitness'
import { outlineWeekLoads, plannedLoadByDay, projectionBasisLabel, projectRaceFitness, type ProjectionBasis } from './projection'
import { loadRatio, ratioZone, RATIO_MIN_CTL, weeklyLoads, type RatioZone } from '../../../shared/loadRatio'
import { loadPerMinute } from '../season/build'
import { mergePlanSessions } from '../../utils/plan-merge'
import {
  computeReadinessDetail,
  READINESS_HISTORY_DAYS,
  type ReadinessDetail,
} from '~~/shared/readiness'

/**
 * Aggregates everything Phase 6 needs:
 *  - race-progress projection (CTL trajectory vs days-to-race)
 *  - weekly adherence (planned hours vs actual)
 *  - sport balance (last 8 weeks)
 *  - readiness signal (HRV/RHR/sleep recent vs baseline)
 *
 * Used by the stats page directly + as grounding for AI insight generation.
 * Heavy lifting stays in-process — at our scale it's <2ms over ~500 rows.
 */

export type RaceProgressPoint = {
  date: string
  ctl: number
  atl: number
  tsb: number
  isProjection: boolean
}

export type RaceProgress = {
  raceId: number
  raceName: string
  raceDate: string
  priority: 'A' | 'B' | 'C'
  daysOut: number
  weeksOut: number
  currentCtl: number | null
  projectedCtl: number | null
  peakCtlSoFar: number | null
  fitnessTrend: 'rising' | 'flat' | 'declining' | 'unknown'
  trajectory: RaceProgressPoint[]
  /** Which load model drove the projection; same function as the Season river. */
  projectionBasis: ProjectionBasis | null
  projectionLabel: string | null
}

export type WeeklyAdherence = {
  weekNumber: number
  weekStart: string
  phase: string
  plannedHours: number
  actualHours: number
  adherencePct: number | null
  status: 'on_target' | 'over' | 'under' | 'missed' | 'unscored'
}

export type ReadinessSignal = {
  date: string
  hrv: number | null
  restingHr: number | null
  sleepHours: number | null
  sleepScore: number | null
}


/**
 * Load-management read derived from the same form series the chart uses.
 * Deterministic — replaces the old AI insights panel with numbers an athlete
 * can act on: how fast fitness is ramping, whether this week is a jump on the
 * usual one (ATL ÷ CTL, shared/loadRatio.ts), and how monotonous the week has been.
 */
export type TrainingStatus = {
  ctlNow: number | null
  ctl4wkAgo: number | null
  /** CTL change over the last 7 days, i.e. ramp per week. */
  rampPerWeek: number | null
  /** Weekly pace: ATL × 7, "what a week at your recent pace adds up to". */
  acute7: number | null
  /** Usual week: CTL × 7. */
  chronicWeekly: number | null
  /** ATL ÷ CTL (shared/loadRatio.ts), the same ratio the Fitness chart shows. */
  acwr: number | null
  /** Size-of-change zone for `acwr` (lighter / usual / jump / big_jump). */
  acwrZone: RatioZone
  /** Foster monotony: mean daily load / SD of daily load over last 7 days. */
  monotony: number | null
  /** Foster strain: weekly load × monotony. */
  strain: number | null
  fitnessTrend: 'rising' | 'flat' | 'declining' | 'unknown'
  tsbNow: number | null
  headline: string
}

export type SportBalance = {
  sport: 'swim' | 'bike' | 'run' | 'strength' | 'other'
  hoursLast8Weeks: number
  loadLast8Weeks: number
  sharePct: number
}

export type InsightsContext = {
  generatedAt: string
  todayIso: string
  athlete: {
    ftpWatts: number | null
    cssSecondsPer100m: number | null
    thresholdPacePerKmSeconds: number | null
    maxHr: number | null
  }
  raceProgress: RaceProgress[]
  weeklyAdherence: WeeklyAdherence[]
  sportBalance: SportBalance[]
  readinessTrend: ReadinessSignal[]
  /** Same readiness model as the Health page / Home (shared/readiness.ts). */
  readinessNow: ReadinessDetail
  formNow: { ctl: number | null; atl: number | null; tsb: number | null }
  trainingStatus: TrainingStatus
  recentNotes: Array<{
    date: string
    sessionType: string
    rpe: number | null
    notes: string
  }>
}

/* ─────────────────────────── Public entry ─────────────────────────── */

export async function buildInsightsContext(userId: string): Promise<InsightsContext> {
  const db = useDb()
  // "Today" in the athlete's timezone — a UTC date would put a 01:00 session
  // (UTC+3) on yesterday and mark today's wellness stale.
  const todayIso = await loadAthleteToday(userId, db)
  const today = parseISO(todayIso)
  const from = isoDate(addDays(today, -180))

  const plan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
  })

  const [
    activitiesRows,
    wellnessRows,
    metricsRow,
    profileRow,
    planRaceRows,
    weekRows,
    sessionRows,
    logRows,
    overrideRows,
    moveRows,
  ] = await Promise.all([
    db.query.intervalsIcuWorkouts.findMany({
      where: and(
        userLiveWorkouts(userId),
        gte(schema.intervalsIcuWorkouts.workoutDate, from),
      ),
      orderBy: [asc(schema.intervalsIcuWorkouts.workoutDate)],
    }),
    db.query.intervalsIcuWellness.findMany({
      where: and(
        eq(schema.intervalsIcuWellness.userId, userId),
        gte(schema.intervalsIcuWellness.entryDate, from),
      ),
      orderBy: [asc(schema.intervalsIcuWellness.entryDate)],
    }),
    db.query.athleteMetrics.findFirst({ where: eq(schema.athleteMetrics.userId, userId) }),
    db.query.athleteProfiles.findFirst({ where: eq(schema.athleteProfiles.userId, userId) }),
    plan
      ? db.query.planRaces.findMany({ where: eq(schema.planRaces.planId, plan.id) })
      : Promise.resolve([] as Array<{ raceId: number; priority: string }>),
    plan
      ? db.query.planWeeks.findMany({
          where: eq(schema.planWeeks.planId, plan.id),
          orderBy: [asc(schema.planWeeks.weekNumber)],
        })
      : Promise.resolve([]),
    plan
      ? db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, plan.id) })
      : Promise.resolve([]),
    plan
      ? db.query.sessionLogs.findMany({
          where: and(
            eq(schema.sessionLogs.userId, userId),
            eq(schema.sessionLogs.planId, plan.id),
          ),
          orderBy: [desc(schema.sessionLogs.updatedAt)],
          limit: 20,
        })
      : Promise.resolve([]),
    plan
      ? db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, plan.id) })
      : Promise.resolve([]),
    plan
      ? db.query.sessionScheduleOverrides.findMany({ where: eq(schema.sessionScheduleOverrides.planId, plan.id) })
      : Promise.resolve([]),
  ])

  const activities = activitiesRows.map((r) => r.payload as unknown as Activity)
  const metrics = (metricsRow?.payload ?? {}) as Record<string, unknown>
  const profile = (profileRow?.payload ?? {}) as Record<string, unknown>

  const athlete = {
    ftpWatts: (metrics.ftpWatts as number | null | undefined) ?? null,
    cssSecondsPer100m: (metrics.cssSecondsPer100m as number | null | undefined) ?? null,
    thresholdPacePerKmSeconds:
      (metrics.thresholdPacePerKmSeconds as number | null | undefined) ?? null,
    maxHr: (profile.maxHr as number | null | undefined) ?? null,
  }

  /* ─── form: shared fitness series (intervals ctl/atl first, EWMA fallback) ─── */
  const fitnessInputs = fitnessInputsFromRows(
    activities,
    wellnessRows.map((r) => ({ date: r.entryDate, payload: r.payload })),
  )
  const dailyLoad = fitnessInputs.dailyLoad
  // History points are never "projections" here — that flag is reserved for
  // the forward race projection below.
  const formSeries: RaceProgressPoint[] = buildFitnessSeries({
    startDate: from,
    endDate: todayIso,
    inputs: fitnessInputs,
    seed: hasFitnessAnchors(fitnessInputs) ? null : await loadColdStartSeed(userId, from),
  }).map((p) => ({ date: p.date, ctl: p.ctl, atl: p.atl, tsb: p.tsb, isProjection: false }))
  const last = formSeries[formSeries.length - 1]
  const formNow = {
    ctl: last?.ctl ?? null,
    atl: last?.atl ?? null,
    tsb: last?.tsb ?? null,
  }

  const trainingStatus = computeTrainingStatus(formSeries, dailyLoad)

  /* ─── race progress (projected CTL to race date if it's in the future) ─── */
  const races = planRaceRows.length
    ? await db.query.races.findMany({ where: eq(schema.races.userId, userId) })
    : []
  const racesById = new Map(races.map((r) => [r.id, r]))
  const lpm = loadPerMinute(
    activities.map((a) => ({ externalId: a.externalId, date: a.date, sport: a.sport, title: a.title ?? null, durationSec: a.durationSec ?? null, distanceM: a.distanceM ?? null, trainingLoad: a.trainingLoad ?? null })),
    todayIso,
  )
  const plannedLoad = plan ? plannedLoadByDay(mergePlanSessions(sessionRows, overrideRows, moveRows), lpm) : null
  const outlineLoad = plan ? outlineWeekLoads(plan.startDate, weekRows, lpm) : null

  const raceProgress: RaceProgress[] = []
  for (const pr of planRaceRows) {
    const r = racesById.get(pr.raceId)
    if (!r) continue
    const raceDate = r.raceDate
    const daysOut = Math.round(
      (parseISO(raceDate).getTime() - today.getTime()) / 86_400_000,
    )

    let trajectory = formSeries.slice(-28)
    let projectionBasis: ProjectionBasis | null = null
    let projectionLabel: string | null = null
    if (daysOut > 0 && last) {
      // Shared with the Season river: the effective plan where its weeks have
      // sessions, the outline's weekly target where they don't, current
      // rhythm (tapered into the race) outside the plan.
      const projection = projectRaceFitness({
        seed: last,
        endDate: raceDate,
        dailyLoad,
        plannedLoadByDay: plannedLoad,
        planWindow: plan ? { startDate: plan.startDate, endDate: plan.endDate } : null,
        outlineLoadByWeek: outlineLoad,
        race: { date: raceDate, priority: pr.priority },
      })
      projectionBasis = projection.basis
      projectionLabel = projectionBasisLabel(projection)
      trajectory = [
        ...formSeries.slice(-28),
        ...projection.points.map((p) => ({
          date: p.date,
          ctl: p.ctl,
          atl: p.atl,
          tsb: p.tsb,
          isProjection: true,
        })),
      ]
    }

    const peakCtl = formSeries.reduce((max, p) => (p.ctl > max ? p.ctl : max), 0)
    const projectedCtl = trajectory[trajectory.length - 1]?.ctl ?? null
    const recent14 = formSeries.slice(-14)
    let fitnessTrend: RaceProgress['fitnessTrend'] = 'unknown'
    if (recent14.length >= 7) {
      const firstHalf = recent14.slice(0, Math.floor(recent14.length / 2))
      const secondHalf = recent14.slice(Math.floor(recent14.length / 2))
      const firstAvg = firstHalf.reduce((s, p) => s + p.ctl, 0) / firstHalf.length
      const secondAvg = secondHalf.reduce((s, p) => s + p.ctl, 0) / secondHalf.length
      const diff = secondAvg - firstAvg
      if (diff > 1) fitnessTrend = 'rising'
      else if (diff < -1) fitnessTrend = 'declining'
      else fitnessTrend = 'flat'
    }

    raceProgress.push({
      raceId: r.id,
      raceName: r.name,
      raceDate,
      priority: pr.priority as 'A' | 'B' | 'C',
      daysOut,
      weeksOut: Math.round(daysOut / 7),
      currentCtl: formNow.ctl,
      projectedCtl,
      peakCtlSoFar: peakCtl > 0 ? Math.round(peakCtl * 10) / 10 : null,
      fitnessTrend,
      trajectory,
      projectionBasis,
      projectionLabel,
    })
  }
  raceProgress.sort((a, b) => a.raceDate.localeCompare(b.raceDate))

  /* ─── weekly adherence (last 6 weeks) ─── */
  const TRAINING_SPORTS = new Set<string>(['swim', 'bike', 'run', 'strength'])
  let weeklyAdherence: WeeklyAdherence[] = []
  if (plan && weekRows.length > 0 && sessionRows.length > 0) {
    const startDate = parseISO(plan.startDate)
    const sessionsByWeek = new Map<number, typeof sessionRows>()
    for (const s of sessionRows) {
      const list = sessionsByWeek.get(s.weekNumber) ?? []
      list.push(s)
      sessionsByWeek.set(s.weekNumber, list)
    }
    const logsByKey = new Map<string, (typeof logRows)[number]>()
    for (const l of logRows) {
      logsByKey.set(`${l.sessionKey}:${l.weekNumber}`, l)
    }

    // last 6 weeks including current
    const recentWeeks = weekRows
      .filter((w) => {
        const weekStart = addDays(startDate, (w.weekNumber - 1) * 7)
        const weekEnd = addDays(weekStart, 6)
        return weekEnd <= addDays(today, 14) // only show past or current weeks
      })
      .slice(-6)

    weeklyAdherence = recentWeeks.map((w): WeeklyAdherence => {
      const weekStart = isoDate(addDays(startDate, (w.weekNumber - 1) * 7))
      const sessions = (sessionsByWeek.get(w.weekNumber) ?? []).filter((s) => s.type !== 'rest')
      const plannedMin = sessions.reduce((sum, s) => sum + (s.durationMin ?? 0), 0)
      // What was actually trained that week: real activities (training sports
      // only), not manual session logs, which most athletes never fill in.
      const weekEndIso = isoDate(addDays(parseISO(weekStart), 6))
      const trainedMin = activities.reduce((sum, a) => {
        if (a.date < weekStart || a.date > weekEndIso || !TRAINING_SPORTS.has(a.sport)) return sum
        return sum + (a.movingTimeSec ?? a.durationSec ?? 0) / 60
      }, 0)
      const loggedMin = sessions.reduce((sum, s) => {
        const log = logsByKey.get(`${s.sessionKey}:${s.weekNumber}`)
        return log?.completed ? sum + (log.actualDurationMin ?? s.durationMin ?? 0) : sum
      }, 0)
      const actualMin = Math.max(trainedMin, loggedMin)
      const plannedHours = Math.round((plannedMin / 60) * 10) / 10
      const actualHours = Math.round((actualMin / 60) * 10) / 10
      const pct = plannedMin > 0 ? Math.round((actualMin / plannedMin) * 100) : null
      // Only a finished week can be scored; the current one is still in progress.
      const isPast = weekEndIso < todayIso
      let status: WeeklyAdherence['status'] = 'unscored'
      if (isPast) {
        if (pct === null) status = 'unscored'
        else if (pct >= 110) status = 'over'
        else if (pct >= 85) status = 'on_target'
        else if (pct >= 50) status = 'under'
        else status = 'missed'
      }
      return {
        weekNumber: w.weekNumber,
        weekStart,
        phase: w.phase,
        plannedHours,
        actualHours,
        adherencePct: pct,
        status,
      }
    })
  }

  /* ─── sport balance (last 8 weeks) ─── */
  const eightWeeksAgo = isoDate(addDays(today, -56))
  type SportKey = 'swim' | 'bike' | 'run' | 'strength' | 'other'
  const totals: Record<SportKey, { hours: number; load: number }> = {
    swim: { hours: 0, load: 0 },
    bike: { hours: 0, load: 0 },
    run: { hours: 0, load: 0 },
    strength: { hours: 0, load: 0 },
    other: { hours: 0, load: 0 },
  }
  for (const a of activities) {
    if (!a.date || a.date < eightWeeksAgo) continue
    const sport: SportKey =
      a.sport === 'swim' || a.sport === 'bike' || a.sport === 'run' || a.sport === 'strength'
        ? a.sport
        : 'other'
    totals[sport].hours += (a.durationSec ?? 0) / 3600
    totals[sport].load += a.trainingLoad ?? 0
  }
  const totalLoad = Object.values(totals).reduce((s, t) => s + t.load, 0)
  const sportBalance: SportBalance[] = (Object.keys(totals) as SportKey[]).map((sport) => ({
    sport,
    hoursLast8Weeks: Math.round(totals[sport].hours * 10) / 10,
    loadLast8Weeks: Math.round(totals[sport].load),
    sharePct: totalLoad > 0 ? Math.round((totals[sport].load / totalLoad) * 100) : 0,
  }))

  /* ─── readiness trend (rolling + baseline window, oldest → newest) ─── */
  // READINESS_HISTORY_DAYS (7-day rolling + 60-day baseline) so the UI compares
  // the recent window against the same baseline the readiness score uses
  // (shared/readiness.ts). The stored wellness payload uses `hrvRmssd`/`sleepDurationSec`
  // (intervals.icu never sends a `readiness` score for our athletes), so we map
  // from the real fields rather than the optimistic ones the old code read.
  const readinessFrom = isoDate(addDays(today, -(READINESS_HISTORY_DAYS - 1)))
  const readinessTrend: ReadinessSignal[] = wellnessRows
    .filter((row) => row.entryDate >= readinessFrom)
    .map((row) => {
      const p = (row.payload ?? {}) as {
        hrvRmssd?: number | null
        restingHr?: number | null
        sleepDurationSec?: number | null
        sleepScore?: number | null
      }
      return {
        date: row.entryDate,
        hrv: p.hrvRmssd ?? null,
        restingHr: p.restingHr ?? null,
        sleepHours: p.sleepDurationSec ? p.sleepDurationSec / 3600 : null,
        sleepScore: p.sleepScore ?? null,
      }
    })

  const readinessNow = computeReadinessDetail(
    wellnessRows.map((row) => {
      const p = (row.payload ?? {}) as Record<string, unknown>
      const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
      return {
        date: row.entryDate,
        hrvRmssd: n(p.hrvRmssd),
        restingHr: n(p.restingHr),
        sleepScore: n(p.sleepScore),
        sleepDurationSec: n(p.sleepDurationSec),
        readiness: n(p.readiness),
      }
    }),
    { today: todayIso },
  )

  /* ─── recent notes from logs ─── */
  const recentNotes = logRows
    .filter((l) => (l.notes ?? '').trim().length > 0)
    .slice(0, 8)
    .map((l) => ({
      date: l.sessionDate ?? l.updatedAt.toISOString().slice(0, 10),
      sessionType: l.sessionType ?? 'session',
      rpe: l.rpe,
      notes: l.notes ?? '',
    }))

  return {
    generatedAt: new Date().toISOString(),
    todayIso,
    athlete,
    raceProgress,
    weeklyAdherence,
    sportBalance,
    readinessTrend,
    readinessNow,
    formNow,
    trainingStatus,
    recentNotes,
  }
}

/* ───────────────────────── Training status math ───────────────────────── */

const round1 = (v: number) => Math.round(v * 10) / 10
const round2 = (v: number) => Math.round(v * 100) / 100

function computeTrainingStatus(
  series: RaceProgressPoint[],
  dailyLoad: Map<string, number>,
): TrainingStatus {
  const empty: TrainingStatus = {
    ctlNow: null,
    ctl4wkAgo: null,
    rampPerWeek: null,
    acute7: null,
    chronicWeekly: null,
    acwr: null,
    acwrZone: 'unknown',
    monotony: null,
    strain: null,
    fitnessTrend: 'unknown',
    tsbNow: null,
    headline: 'Sync some activities to see your training status.',
  }
  if (series.length === 0) return empty

  const n = series.length
  const last = series[n - 1]!
  const ctlNow = last.ctl
  const ctl7 = series[n - 1 - 7]?.ctl ?? null
  const ctl4wkAgo = series[n - 1 - 28]?.ctl ?? null
  const rampPerWeek = ctl7 !== null ? round1(ctlNow - ctl7) : null

  const loadsLast7 = series.slice(-7).map((p) => dailyLoad.get(p.date) ?? 0)
  const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0)

  // One calculation everywhere: the EWMA ratio ATL ÷ CTL, in week-sized units.
  const acwr = loadRatio(last.atl, last.ctl)
  const weekly = last.ctl >= RATIO_MIN_CTL ? weeklyLoads(last.atl, last.ctl) : null
  const acute7 = weekly ? weekly.weekPace : null
  const chronicWeekly = weekly ? weekly.usualWeek : null
  const acwrZone: RatioZone = ratioZone(acwr)

  // Foster monotony/strain over the last 7 days (zeros included — a rest day
  // is part of the rhythm).
  let monotony: number | null = null
  let strain: number | null = null
  if (loadsLast7.length >= 2) {
    const mean = sum(loadsLast7) / loadsLast7.length
    const variance =
      loadsLast7.reduce((s, v) => s + (v - mean) ** 2, 0) / loadsLast7.length
    const sd = Math.sqrt(variance)
    if (sd > 0 && mean > 0) {
      monotony = round2(mean / sd)
      strain = Math.round(sum(loadsLast7) * monotony)
    }
  }

  const recent14 = series.slice(-14)
  let fitnessTrend: TrainingStatus['fitnessTrend'] = 'unknown'
  if (recent14.length >= 7) {
    const mid = Math.floor(recent14.length / 2)
    const firstAvg = recent14.slice(0, mid).reduce((s, p) => s + p.ctl, 0) / mid
    const secondAvg =
      recent14.slice(mid).reduce((s, p) => s + p.ctl, 0) / (recent14.length - mid)
    const diff = secondAvg - firstAvg
    if (diff > 1) fitnessTrend = 'rising'
    else if (diff < -1) fitnessTrend = 'declining'
    else fitnessTrend = 'flat'
  }

  return {
    ctlNow,
    ctl4wkAgo,
    rampPerWeek,
    acute7,
    chronicWeekly,
    acwr,
    acwrZone,
    monotony,
    strain,
    fitnessTrend,
    tsbNow: last.tsb,
    headline: buildStatusHeadline({ fitnessTrend, acwrZone, monotony, tsb: last.tsb }),
  }
}

function buildStatusHeadline(args: {
  fitnessTrend: TrainingStatus['fitnessTrend']
  acwrZone: RatioZone
  monotony: number | null
  tsb: number
}): string {
  const parts: string[] = []

  if (args.fitnessTrend === 'rising') parts.push('Fitness is building')
  else if (args.fitnessTrend === 'declining') parts.push('Fitness is slipping')
  else if (args.fitnessTrend === 'flat') parts.push('Fitness is holding steady')

  switch (args.acwrZone) {
    case 'big_jump':
      parts.push('this week is a very big jump on your usual one, fine for a race or a planned camp but not for long')
      break
    case 'jump':
      parts.push('this week is a step up on your usual one, so guard recovery')
      break
    case 'usual':
      parts.push('this week is close to your usual load')
      break
    case 'lighter':
      parts.push('load has eased off, ideal for a taper and a cost otherwise')
      break
    default:
      break
  }

  if (args.monotony !== null && args.monotony > 2) {
    parts.push('the week is monotonous — sharpen the contrast between hard and easy days')
  }

  if (parts.length === 0) {
    return args.tsb >= 0
      ? 'Rested and balanced — a good window to add intensity.'
      : 'Carrying fatigue — keep an eye on recovery markers.'
  }

  const sentence = parts
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join('. ')
  return sentence.endsWith('.') ? sentence : `${sentence}.`
}
