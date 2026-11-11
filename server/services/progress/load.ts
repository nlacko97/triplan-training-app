import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { addDaysIso } from '../../utils/date-tz'
import { loadFitnessSeries } from '../insights/fitness'
import { phaseBands, planSegments } from '../season/build'
import type { ThresholdValues } from '../../db/schema/athlete'
import type { FitSwimLength } from '../sync/fitSummary'
import type { AnnotationsResponse, MonthPoint, PhaseBand, ProgressResponse, SeriesPoint } from '~~/shared/progress'
import { bikeSourceOf, buildCloud, dominantBikeSource, effBand, monthlyAtRefHr, pooledSlope, referenceOf, selectEffPoints, type EffActivity } from '~~/shared/efficiency'
import { buildThresholdSeries, type ActivityThresholdStamp } from './thresholds'
import { buildAnnotations } from './annotations'
import { buildIntensity, type IntensityActivity } from './intensity'

/**
 * DB loader for the Progress page (/api/progress). One pass over the
 * athlete's whole history (it starts Jan 2025, ~1k rows), lean columns only.
 * Works for Garmin-only athletes: their rows are projected into the same
 * table (source = 'garmin'), CTL comes from fitness.ts with its cold-start
 * seed, and nothing here calls intervals.icu.
 */

const P = schema.intervalsIcuWorkouts.payload
const R = schema.intervalsIcuWorkouts.raw
const W = schema.intervalsIcuWorkouts

type Lean = EffActivity & {
  durationSec: number | null
  zoneTimes: unknown
  hrZoneTimes: number[] | null
  swimPoolLengthM: number | null
}

export async function loadProgressBase(userId: string) {
  const db = useDb()
  const today = await loadAthleteToday(userId, db)
  const [rows, historyRows, metricsRow, profileRow] = await Promise.all([
    db
      .select({
        externalId: W.externalId,
        date: W.workoutDate,
        p: sql<Record<string, unknown>>`jsonb_build_object(
          'sport', ${P}->'sport', 'title', ${P}->'title', 'movingTimeSec', ${P}->'movingTimeSec',
          'durationSec', ${P}->'durationSec', 'distanceM', ${P}->'distanceM', 'avgHr', ${P}->'avgHr',
          'maxHr', ${P}->'maxHr', 'paceSecondsPerKm', ${P}->'paceSecondsPerKm',
          'gradeAdjustedPaceSecondsPerKm', ${P}->'gradeAdjustedPaceSecondsPerKm',
          'elevationGainM', ${P}->'elevationGainM', 'avgPower', ${P}->'avgPower',
          'weightedAvgPower', ${P}->'weightedAvgPower', 'decoupling', ${P}->'decoupling',
          'avgTempC', ${P}->'avgTempC', 'isRace', ${P}->'isRace', 'isTrainer', ${P}->'isTrainer',
          'zoneTimes', ${P}->'powerZoneTimesSec', 'hrZoneTimes', ${P}->'hrZoneTimesSec',
          'swimPoolLengthM', ${P}->'swimPoolLengthM')`,
        stamp: sql<Record<string, unknown> | null>`case when ${R} is null then null else jsonb_build_object(
          'ftp', ${R}->'icu_ftp', 'tp', ${R}->'threshold_pace', 'lthr', ${R}->'lthr') end`,
        swim: sql<FitSwimLength[] | null>`case when ${W.sportType} = 'swim' then ${W.fitSummary}->'swim'->'lengths' else null end`,
      })
      .from(W)
      .where(and(userLiveWorkouts(userId), lte(W.workoutDate, today)))
      .orderBy(asc(W.workoutDate)),
    db.query.athleteThresholdHistory.findMany({
      where: eq(schema.athleteThresholdHistory.userId, userId),
      orderBy: [asc(schema.athleteThresholdHistory.effectiveDate)],
    }),
    db.query.athleteMetrics.findFirst({ where: eq(schema.athleteMetrics.userId, userId) }),
    db.query.athleteProfiles.findFirst({ where: eq(schema.athleteProfiles.userId, userId) }),
  ])

  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
  const arr = (v: unknown) => (Array.isArray(v) && v.every((x) => typeof x === 'number') ? (v as number[]) : null)
  const acts: Lean[] = []
  const stamps: ActivityThresholdStamp[] = []
  const swims: Array<{ date: string; pool: number | null; lengths: FitSwimLength[] }> = []
  for (const r of rows) {
    if (!r.date) continue
    const p = r.p ?? {}
    const sport = String(p.sport ?? 'other')
    acts.push({
      externalId: r.externalId,
      date: r.date,
      sport,
      title: typeof p.title === 'string' ? p.title : null,
      movingTimeSec: num(p.movingTimeSec),
      durationSec: num(p.durationSec),
      distanceM: num(p.distanceM),
      avgHr: num(p.avgHr),
      maxHr: num(p.maxHr),
      paceSecondsPerKm: num(p.paceSecondsPerKm),
      gradeAdjustedPaceSecondsPerKm: num(p.gradeAdjustedPaceSecondsPerKm),
      elevationGainM: num(p.elevationGainM),
      avgPower: num(p.avgPower),
      weightedAvgPower: num(p.weightedAvgPower),
      decoupling: num(p.decoupling),
      avgTempC: num(p.avgTempC),
      isRace: p.isRace === true,
      isTrainer: p.isTrainer === true,
      zoneTimes: p.zoneTimes ?? null,
      hrZoneTimes: arr(p.hrZoneTimes),
      swimPoolLengthM: num(p.swimPoolLengthM),
    })
    if (r.stamp) stamps.push({ date: r.date, sport, ftp: num(r.stamp.ftp), thresholdPaceMs: num(r.stamp.tp), lthr: num(r.stamp.lthr) })
    if (Array.isArray(r.swim) && r.swim.length) swims.push({ date: r.date, pool: num(p.swimPoolLengthM), lengths: r.swim })
  }

  const metrics = (metricsRow?.payload ?? {}) as Record<string, unknown>
  const profile = (profileRow?.payload ?? {}) as Record<string, unknown>
  const lastHist = (k: 'run' | 'bike') => {
    for (let i = historyRows.length - 1; i >= 0; i--) {
      const l = (historyRows[i]!.payload as ThresholdValues).lthr
      const v = l?.[k] ?? l?.default
      if (v) return v
    }
    return null
  }
  const zone4 = num(metrics.hrZone4Bpm)
  const thresholds = buildThresholdSeries({
    history: historyRows.map((h) => ({ date: h.effectiveDate, values: h.payload as ThresholdValues, source: h.source })),
    stamps,
    current: {
      ftpWatts: num(metrics.ftpWatts),
      thresholdPacePerKmSeconds: num(metrics.thresholdPacePerKmSeconds),
      cssSecondsPer100m: num(metrics.cssSecondsPer100m),
      lthrRun: zone4 ?? num(profile.lthr) ?? lastHist('run'),
      ftpTestDate: typeof metrics.ftpTestDate === 'string' ? metrics.ftpTestDate : null,
      cssTestDate: typeof metrics.cssTestDate === 'string' ? metrics.cssTestDate : null,
    },
    today,
  })
  const lthrRun = zone4 ?? lastHist('run') ?? num(profile.lthr)
  const lthrBike = lastHist('bike') ?? lthrRun
  return { today, acts, swims, thresholds, metrics, lthrRun, lthrBike, zone2Top: num(metrics.hrZone2Bpm) }
}

/** Phase bands of the active plan plus the archived plans' segments. */
async function loadPhases(userId: string): Promise<PhaseBand[]> {
  const db = useDb()
  const plans = await db.query.trainingPlans.findMany({ where: eq(schema.trainingPlans.userId, userId) })
  if (!plans.length) return []
  const stamp = (p: (typeof plans)[number]) => ({ id: p.id, name: p.name, startDate: p.startDate, endDate: p.endDate, createdAt: p.createdAt.getTime() })
  const active = plans.find((p) => p.status === 'active') ?? null
  const past = planSegments(plans.filter((p) => p.status === 'archived').map(stamp), plans.map(stamp))
  const ids = [...(active ? [active.id] : []), ...past.map((p) => p.id)]
  if (!ids.length) return []
  const weeks = await db.query.planWeeks.findMany({ where: inArray(schema.planWeeks.planId, ids) })
  const of = (id: number) => weeks.filter((w) => w.planId === id).map((w) => ({ weekNumber: w.weekNumber, phase: w.phase, targetLoad: w.targetLoad }))
  return [
    ...past.flatMap((p) => phaseBands(p, of(p.id))),
    ...(active ? phaseBands(stamp(active), of(active.id)) : []),
  ]
    .map((b) => ({ start: b.start, end: b.end, phase: b.phase }))
    .sort((a, b) => a.start.localeCompare(b.start))
}

export async function loadAnnotations(
  userId: string,
  window: { from: string; to: string },
  base?: Awaited<ReturnType<typeof loadProgressBase>>,
): Promise<AnnotationsResponse> {
  const db = useDb()
  const b = base ?? (await loadProgressBase(userId))
  const [races, planRaceRows, notes, phases] = await Promise.all([
    db.query.races.findMany({ where: eq(schema.races.userId, userId) }),
    db
      .select({ raceId: schema.planRaces.raceId, priority: schema.planRaces.priority })
      .from(schema.planRaces)
      .innerJoin(schema.trainingPlans, eq(schema.trainingPlans.id, schema.planRaces.planId))
      .where(and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active'))),
    db.query.coachNotes.findMany({ where: eq(schema.coachNotes.userId, userId) }),
    loadPhases(userId),
  ])
  const prio = new Map(planRaceRows.map((r) => [r.raceId, r.priority]))
  return buildAnnotations({
    from: window.from,
    to: window.to,
    races: races.map((r) => ({ id: r.id, name: r.name, date: r.raceDate, priority: prio.get(r.id) ?? null })),
    activities: b.acts.map((a) => ({ externalId: a.externalId, date: a.date, title: a.title, isRace: a.isRace })),
    notes: notes.map((n) => ({ kind: n.kind, title: n.title, body: n.body, effectiveDate: n.effectiveDate, expiresAt: n.expiresAt })),
    thresholds: b.thresholds,
    phases,
  })
}

/** Working pace per swim: median of the faster half of its freestyle lengths, s/100 m. */
export function swimWorkingPace(lengths: FitSwimLength[], pool: number | null): number | null {
  const poolM = pool && pool >= 15 ? pool : null
  if (!poolM) return null
  const paces = lengths
    .filter((l) => l.stroke === 'freestyle' && (l.strokes ?? 0) > 0 && l.sec > 0)
    .map((l) => (l.sec / poolM) * 100)
    .filter((p) => p >= 60 && p <= 240)
    .sort((a, b) => a - b)
  if (paces.length < 8) return null
  const half = paces.slice(0, Math.ceil(paces.length / 2))
  return half[Math.floor(half.length / 2)]!
}

function monthlyMedian(items: Array<{ date: string; value: number }>, minN = 1): MonthPoint[] {
  const by = new Map<string, number[]>()
  for (const i of items) by.set(i.date.slice(0, 7), [...(by.get(i.date.slice(0, 7)) ?? []), i.value])
  return [...by.entries()]
    .filter(([, v]) => v.length >= minN)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => {
      const s = [...v].sort((a, b) => a - b)
      return { month, value: Math.round(s[Math.floor(s.length / 2)]! * 10) / 10, n: v.length }
    })
}

/** CTL over the whole history, one point per week (Sunday), from fitness.ts. */
async function loadCtlWeekly(userId: string, from: string, today: string): Promise<SeriesPoint[]> {
  const chunks: Array<[string, string]> = []
  for (let f = from; f <= today; f = addDaysIso(f, 300)) chunks.push([f, addDaysIso(f, 299) < today ? addDaysIso(f, 299) : today])
  const parts = await Promise.all(chunks.map(([f, t]) => loadFitnessSeries(userId, f, t)))
  const all = parts.flat()
  return all
    .filter((p, i) => new Date(`${p.date}T00:00:00Z`).getUTCDay() === 0 || i === all.length - 1)
    .map((p) => ({ date: p.date, value: p.ctl }))
}

export async function loadProgress(userId: string): Promise<ProgressResponse> {
  const db = useDb()
  const base = await loadProgressBase(userId)
  const { today, acts } = base
  const firstDate = acts[0]?.date ?? null
  const from = firstDate ?? addDaysIso(today, -365)

  const wellness = await db
    .select({
      date: schema.intervalsIcuWellness.entryDate,
      vo2: sql<unknown>`${schema.intervalsIcuWellness.payload}->'vo2max'`,
      rhr: sql<unknown>`${schema.intervalsIcuWellness.payload}->'restingHr'`,
    })
    .from(schema.intervalsIcuWellness)
    .where(and(eq(schema.intervalsIcuWellness.userId, userId), gte(schema.intervalsIcuWellness.entryDate, from), lte(schema.intervalsIcuWellness.entryDate, today)))
    .orderBy(asc(schema.intervalsIcuWellness.entryDate))

  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const vo2max: SeriesPoint[] = []
  const rhrByWeek = new Map<string, number[]>()
  for (const w of wellness) {
    const v = n(w.vo2)
    if (v && v > 20 && (!vo2max.length || vo2max[vo2max.length - 1]!.value !== v)) vo2max.push({ date: w.date, value: v })
    const r = n(w.rhr)
    if (r && r > 25 && r < 110) {
      const d = new Date(`${w.date}T00:00:00Z`)
      const wk = addDaysIso(w.date, -((d.getUTCDay() + 6) % 7))
      rhrByWeek.set(wk, [...(rhrByWeek.get(wk) ?? []), r])
    }
  }
  const restingHr = [...rhrByWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .filter(([, v]) => v.length >= 3)
    .map(([date, v]) => ({ date, value: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 }))

  const runBand = effBand('run', base.lthrRun, base.zone2Top)
  const bikeBand = effBand('bike', base.lthrBike, null)
  const runPts = selectEffPoints(acts, 'run', runBand)
  const bikePts = selectEffPoints(acts, 'bike', bikeBand)
  const window = { from, to: today }
  const runCloud = buildCloud('run', runPts, runBand, window)
  // Indoor and outdoor power don't compare (trainer calibration, coasting): one source at a time.
  const bikeSource = dominantBikeSource(bikePts)
  const bikeOfSource = bikePts.filter((p) => bikeSourceOf(p) === bikeSource)
  const bikeCloud = buildCloud('bike', bikeOfSource, bikeBand, window)
  if (bikeCloud) bikeCloud.points = bikePts
  const atHr = (pts: typeof runPts, sport: 'run' | 'bike') => {
    const ref = referenceOf(pts)
    if (!ref) return []
    return monthlyAtRefHr(pts, pooledSlope(pts, sport).slope, ref.hr)
  }

  const swimPts = base.swims
    .map((s) => ({ date: s.date, value: swimWorkingPace(s.lengths, s.pool) }))
    .filter((s): s is { date: string; value: number } => s.value !== null)

  const [ctl, annotations] = await Promise.all([
    loadCtlWeekly(userId, from, today),
    loadAnnotations(userId, window, base),
  ])

  const intensityActs: IntensityActivity[] = acts.map((a) => ({
    date: a.date,
    sport: a.sport,
    movingTimeSec: a.movingTimeSec ?? a.durationSec,
    zoneTimes: a.zoneTimes,
    hrZoneTimes: a.hrZoneTimes,
  }))

  return {
    today,
    firstDate,
    thresholds: base.thresholds,
    bike: { powerAtHr: atHr(bikeOfSource, 'bike'), powerAtHrSource: bikeSource, cloud: bikeCloud },
    run: { paceAtHr: atHr(runPts, 'run'), cloud: runCloud },
    swim: { workingPace: monthlyMedian(swimPts, 2) },
    engine: { ctl, vo2max, restingHr },
    annotations,
    intensity: buildIntensity(intensityActs, annotations.phases, today),
  }
}
