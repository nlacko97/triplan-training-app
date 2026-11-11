import { and, desc, eq, gte, lte, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { addDays, isoDate, parseISO } from '../plan/date'
import { loadFitnessSeries } from '../insights/fitness'
import { computeReadinessDetail, READINESS_HISTORY_DAYS, type ReadinessInput } from '../../../shared/readiness'
import type { ApiLearnFitness, ApiLearnLongSessions, ApiLearnReadiness, ApiLearnRecords, ApiLearnSessions, ApiLearnThresholds, ApiLearnWellness, LearnRecordCategory, LearnSessionsKind, LearnWellnessMetric } from '../../../shared/learn/yourData'
import { loadThresholdTimeline } from '../load/thresholds'
import { buildRecords } from '../records/build'

/**
 * "In your data" blocks on Learn articles. Owner-only by construction: every
 * loader takes the signed-in user's id and nothing else, and the routes never
 * accept a user id. Each returns answer-shaped data the component draws as is.
 */

const shift = (iso: string, days: number) => isoDate(addDays(parseISO(iso), days))

export const FITNESS_DAYS = 84
export const HRV_DAYS = 60
export const LONG_SESSION_MIN_SEC = 90 * 60
export const LONG_SESSION_WINDOW_DAYS = 56

export async function loadLearnFitness(userId: string): Promise<ApiLearnFitness> {
  const today = await loadAthleteToday(userId)
  const series = await loadFitnessSeries(userId, shift(today, -(FITNESS_DAYS - 1)), today)
  const points = series.map((p) => ({ date: p.date, ctl: p.ctl, atl: p.atl, tsb: p.tsb, projected: p.isProjection }))
  const hasLoad = series.some((p) => p.load > 0 || p.ctl > 0)
  return { today, points: hasLoad ? points : [] }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

const WELLNESS_FIELD: Record<LearnWellnessMetric, 'hrvRmssd' | 'restingHr' | 'sleepDurationSec' | 'vo2max'> = {
  hrv: 'hrvRmssd',
  'resting-hr': 'restingHr',
  sleep: 'sleepDurationSec',
  vo2max: 'vo2max',
}

/**
 * Daily wellness series for one metric over the last 60 days, with the same
 * 7-day mean and normal band the readiness model uses (HRV, resting HR).
 * Sleep has no band: it is read against an absolute target.
 */
export async function loadLearnWellness(userId: string, metric: LearnWellnessMetric): Promise<ApiLearnWellness> {
  const today = await loadAthleteToday(userId)
  const from = shift(today, -(HRV_DAYS + READINESS_HISTORY_DAYS))
  const rows = await useDb()
    .select({ date: schema.intervalsIcuWellness.entryDate, payload: schema.intervalsIcuWellness.payload })
    .from(schema.intervalsIcuWellness)
    .where(and(eq(schema.intervalsIcuWellness.userId, userId), gte(schema.intervalsIcuWellness.entryDate, from), lte(schema.intervalsIcuWellness.entryDate, today)))
    .orderBy(schema.intervalsIcuWellness.entryDate)
  const field = WELLNESS_FIELD[metric]
  const scale = metric === 'sleep' ? 1 / 3600 : 1
  const values = rows.map((r) => {
    const v = num(r.payload?.[field])
    return { date: String(r.date), v: v !== null && v > 0 ? v * scale : null, score: num(r.payload?.sleepScore) }
  })
  // Readiness math on this metric alone (HRV and resting HR use the same scoring).
  const entries: ReadinessInput[] = values.map((x) => ({
    date: x.date,
    hrvRmssd: metric === 'hrv' ? x.v : null,
    restingHr: metric === 'resting-hr' ? x.v : null,
    sleepScore: null,
    sleepDurationSec: null,
  }))
  const pickComp = (d: ReturnType<typeof computeReadinessDetail>) => (metric === 'resting-hr' ? d.components.restingHr : d.components.hrv)
  const startDisplay = shift(today, -(HRV_DAYS - 1))
  const days: ApiLearnWellness['days'] = []
  for (let i = 0; i < values.length; i++) {
    const x = values[i]!
    if (x.date < startDisplay) continue
    if (metric === 'sleep' || metric === 'vo2max') {
      const win = values.slice(0, i + 1).filter((y) => y.date > shift(x.date, -7) && y.v !== null)
      days.push({ date: x.date, value: x.v, mean7: win.length ? win.reduce((a, y) => a + y.v!, 0) / win.length : null, low: null, high: null, score: x.score })
      continue
    }
    const c = pickComp(computeReadinessDetail(entries.slice(0, i + 1), { today: x.date }))
    days.push({ date: x.date, value: x.v, mean7: c.rollingMean, low: c.normalLow, high: c.normalHigh, score: null })
  }
  const readings = days.filter((d) => d.value !== null).length
  if (readings < 7) return { today, metric, days: [], latest: null }
  const last = [...days].reverse().find((d) => d.value !== null)!
  let latest: ApiLearnWellness['latest']
  if (metric === 'sleep' || metric === 'vo2max') {
    const recent = days.slice(-7).filter((d) => d.value !== null)
    latest = {
      date: last.date, value: last.value, mean7: last.mean7, low: null, high: null, baselineMean: null,
      status: 'unknown', baselinePoints: 0, daysStale: Math.max(0, Math.round((Date.parse(today) - Date.parse(last.date)) / 86_400_000)),
      shortNights: metric === 'sleep' ? recent.filter((d) => d.value! < 7).length : null, score: last.score,
    }
  } else {
    const d = computeReadinessDetail(entries, { today })
    const c = pickComp(d)
    latest = {
      date: d.asOfDate, value: c.latest, mean7: c.rollingMean, low: c.normalLow, high: c.normalHigh, baselineMean: c.baselineMean,
      status: c.status, baselinePoints: c.baselinePoints, daysStale: d.daysStale, shortNights: null, score: null,
    }
  }
  return { today, metric, days, latest }
}

/** Today's readiness, broken into its parts (HRV, resting HR, sleep). */
export async function loadLearnReadiness(userId: string): Promise<ApiLearnReadiness> {
  const today = await loadAthleteToday(userId)
  const rows = await useDb()
    .select({ date: schema.intervalsIcuWellness.entryDate, payload: schema.intervalsIcuWellness.payload })
    .from(schema.intervalsIcuWellness)
    .where(and(eq(schema.intervalsIcuWellness.userId, userId), gte(schema.intervalsIcuWellness.entryDate, shift(today, -READINESS_HISTORY_DAYS)), lte(schema.intervalsIcuWellness.entryDate, today)))
    .orderBy(schema.intervalsIcuWellness.entryDate)
  const entries: ReadinessInput[] = rows.map((r) => ({
    date: String(r.date),
    hrvRmssd: num(r.payload?.hrvRmssd),
    restingHr: num(r.payload?.restingHr),
    sleepScore: num(r.payload?.sleepScore),
    sleepDurationSec: num(r.payload?.sleepDurationSec),
  }))
  const d = computeReadinessDetail(entries, { today })
  if (d.score === null) return { today, detail: null }
  return { today, detail: d }
}

export async function loadLearnLongSessions(userId: string): Promise<ApiLearnLongSessions> {
  const today = await loadAthleteToday(userId)
  const W = schema.intervalsIcuWorkouts
  const moving = sql<number>`coalesce((${W.payload}->>'movingTimeSec')::numeric, (${W.payload}->>'durationSec')::numeric, 0)`
  const rows = await useDb()
    .select({
      externalId: W.externalId,
      date: W.workoutDate,
      sport: W.sportType,
      title: sql<string | null>`${W.payload}->>'title'`,
      movingSec: moving,
      load: sql<string | null>`${W.payload}->>'trainingLoad'`,
      intensity: sql<string | null>`${W.payload}->>'intensity'`,
      carbsUsedG: sql<string | null>`${W.raw}->>'carbs_used'`,
    })
    .from(W)
    .where(
      and(
        userLiveWorkouts(userId),
        gte(W.workoutDate, shift(today, -LONG_SESSION_WINDOW_DAYS)),
        lte(W.workoutDate, today),
        sql`${W.sportType} in ('bike', 'run', 'swim', 'brick')`,
        sql`${moving} >= ${LONG_SESSION_MIN_SEC}`,
      ),
    )
    .orderBy(desc(W.workoutDate))
    .limit(6)
  const n = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
  return {
    today,
    sessions: rows.map((r) => ({
      externalId: r.externalId,
      date: String(r.date),
      sport: String(r.sport),
      title: r.title ?? 'Session',
      movingSec: Math.round(Number(r.movingSec)),
      load: n(r.load) !== null ? Math.round(n(r.load)!) : null,
      intensity: n(r.intensity),
      carbsUsedG: n(r.carbsUsedG) && n(r.carbsUsedG)! > 0 ? Math.round(n(r.carbsUsedG)!) : null,
    })),
  }
}

/** Glossary keys the athlete has data for ("explains numbers you have"). */
export async function loadLearnMine(userId: string): Promise<string[]> {
  const today = await loadAthleteToday(userId)
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  const since = shift(today, -90)
  const has = (expr: ReturnType<typeof sql>) => sql<boolean>`coalesce(bool_or(${expr}), false)`
  const [w] = await db
    .select({
      load: has(sql`(${W.payload}->>'trainingLoad')::numeric > 0`),
      np: has(sql`(${W.payload}->>'weightedAvgPower')::numeric > 0`),
      decoupling: has(sql`${W.payload}->>'decoupling' is not null`),
      ef: has(sql`${W.payload}->>'efficiencyFactor' is not null`),
      pi: has(sql`${W.payload}->>'polarizationIndex' is not null`),
      te: has(sql`${W.payload}->>'trainingEffectAerobic' is not null`),
      long: has(sql`coalesce((${W.payload}->>'movingTimeSec')::numeric, 0) >= ${LONG_SESSION_MIN_SEC}`),
      carbs: has(sql`(${W.raw}->>'carbs_used')::numeric > 0`),
    })
    .from(W)
    .where(and(userLiveWorkouts(userId), gte(W.workoutDate, since)))
  const [h] = await db
    .select({ n: sql<number>`count(*) filter (where ${schema.intervalsIcuWellness.payload}->>'hrvRmssd' is not null)` })
    .from(schema.intervalsIcuWellness)
    .where(and(eq(schema.intervalsIcuWellness.userId, userId), gte(schema.intervalsIcuWellness.entryDate, shift(today, -60))))
  const out: string[] = []
  if (w?.load) out.push('ctl', 'atl', 'tsb', 'tss')
  if (w?.np) out.push('np', 'if', 'vi', 'ftp')
  if (w?.decoupling) out.push('decoupling')
  if (w?.ef) out.push('ef')
  if (w?.pi) out.push('polarization-index')
  if (w?.te) out.push('training-effect')
  if (w?.long || w?.carbs) out.push('carbs')
  if (Number(h?.n ?? 0) >= 7) out.push('hrv', 'readiness')
  return out
}

/** Current thresholds and their recent changes (FTP, run threshold, CSS, LTHR, max HR). */
export async function loadLearnThresholds(userId: string): Promise<ApiLearnThresholds> {
  const today = await loadAthleteToday(userId)
  const tl = await loadThresholdTimeline(userId)
  const c = tl.current
  const lthr = c.lthr ?? null
  const current = {
    ftpWatts: c.ftpWatts ?? null,
    runThresholdSecPerKm: c.runThresholdSecPerKm ?? null,
    swimCssSecPer100m: c.swimCssSecPer100m ?? null,
    lthrRun: lthr?.run ?? lthr?.default ?? null,
    lthrBike: lthr?.bike ?? lthr?.default ?? null,
    maxHr: c.maxHr ?? null,
  }
  // When each value last changed, from the dated history.
  const lastChange: ApiLearnThresholds['lastChange'] = {}
  const keyed: Array<[keyof typeof current, (v: (typeof tl.rows)[number]['values']) => number | null | undefined]> = [
    ['ftpWatts', (v) => v.ftpWatts],
    ['runThresholdSecPerKm', (v) => v.runThresholdSecPerKm],
    ['swimCssSecPer100m', (v) => v.swimCssSecPer100m],
    ['lthrRun', (v) => v.lthr?.run ?? v.lthr?.default],
    ['lthrBike', (v) => v.lthr?.bike ?? v.lthr?.default],
    ['maxHr', (v) => v.maxHr],
  ]
  for (const [k, get] of keyed) {
    let prev: number | null = null
    for (const r of tl.rows) {
      const v = get(r.values)
      if (typeof v !== 'number') continue
      if (prev !== null && v !== prev) lastChange[k] = { date: r.date, from: prev, to: v }
      prev = v
    }
  }
  return { today, current, lastChange }
}


/** Recent sessions with the fields one article explains. */
export async function loadLearnSessions(userId: string, kind: LearnSessionsKind): Promise<ApiLearnSessions> {
  const today = await loadAthleteToday(userId)
  const W = schema.intervalsIcuWorkouts
  const f = (k: string) => sql<string | null>`${W.payload}->>${k}`
  const moving = sql<number>`coalesce((${W.payload}->>'movingTimeSec')::numeric, (${W.payload}->>'durationSec')::numeric, 0)`
  const where = [userLiveWorkouts(userId), lte(W.workoutDate, today)]
  if (kind === 'load') where.push(gte(W.workoutDate, shift(today, -13)), sql`(${W.payload}->>'trainingLoad')::numeric > 0`)
  if (kind === 'power') where.push(gte(W.workoutDate, shift(today, -56)), sql`${W.sportType} = 'bike'`, sql`(${W.payload}->>'weightedAvgPower')::numeric > 0`)
  const has = (k: string) => sql`${W.payload}->>${k} is not null`
  if (kind === 'run-form') where.push(gte(W.workoutDate, shift(today, -56)), sql`${W.sportType} = 'run'`, has('groundContactMs'))
  if (kind === 'swim') where.push(gte(W.workoutDate, shift(today, -84)), sql`${W.sportType} = 'swim'`)
  if (kind === 'zones') where.push(gte(W.workoutDate, shift(today, -28)), has('polarizationIndex'))
  if (kind === 'elevation') where.push(gte(W.workoutDate, shift(today, -56)), sql`${W.sportType} in ('bike', 'run')`, sql`(${W.payload}->>'elevationGainM')::numeric > 0`)
  if (kind === 'moving') where.push(gte(W.workoutDate, shift(today, -28)), sql`(${W.payload}->>'elapsedTimeSec')::numeric > ${moving} + 60`)
  if (kind === 'rpe') where.push(gte(W.workoutDate, shift(today, -28)), has('perceivedExertion'))
  if (kind === 'training-effect') where.push(gte(W.workoutDate, shift(today, -28)), has('trainingEffectAerobic'))
  if (kind === 'durability')
    where.push(gte(W.workoutDate, shift(today, -84)), sql`${W.sportType} in ('bike', 'run')`, sql`${W.payload}->>'decoupling' is not null`, sql`${moving} >= case when ${W.sportType} = 'bike' then 5400 else 3600 end`)
  const rows = await useDb()
    .select({
      externalId: W.externalId,
      date: W.workoutDate,
      sport: W.sportType,
      title: f('title'),
      movingSec: moving,
      load: f('trainingLoad'),
      intensity: f('intensity'),
      np: f('weightedAvgPower'),
      avgPower: f('avgPower'),
      decoupling: f('decoupling'),
      ef: f('efficiencyFactor'),
      distanceM: f('distanceM'),
      elapsedSec: f('elapsedTimeSec'),
      gctMs: f('groundContactMs'),
      voMm: f('verticalOscillationMm'),
      cadence: f('avgCadence'),
      runPowerW: f('runPowerW'),
      gapSecPerKm: f('gradeAdjustedPaceSecondsPerKm'),
      swolf: f('swolf'),
      strokesPerLength: f('swimStrokesPerLength'),
      polarizationIndex: f('polarizationIndex'),
      elevationM: f('elevationGainM'),
      elevationIntervalsM: f('elevationGainIntervalsM'),
      elevationSource: f('elevationSource'),
      rpe: f('perceivedExertion'),
      sessionRpe: f('sessionRpe'),
      teAerobic: f('trainingEffectAerobic'),
      teAnaerobic: f('trainingEffectAnaerobic'),
    })
    .from(W)
    .where(and(...where))
    .orderBy(desc(W.workoutDate))
    .limit(kind === 'load' ? 40 : 8)
  const n = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
  return {
    today,
    kind,
    sessions: rows.map((r) => ({
      externalId: r.externalId,
      date: String(r.date),
      sport: String(r.sport),
      title: r.title ?? 'Session',
      movingSec: Math.round(Number(r.movingSec)),
      load: n(r.load) === null ? null : Math.round(n(r.load)!),
      intensity: n(r.intensity),
      np: n(r.np) === null ? null : Math.round(n(r.np)!),
      avgPower: n(r.avgPower) === null ? null : Math.round(n(r.avgPower)!),
      decoupling: n(r.decoupling),
      ef: n(r.ef),
      distanceM: n(r.distanceM),
      elapsedSec: n(r.elapsedSec) === null ? null : Math.round(n(r.elapsedSec)!),
      gctMs: n(r.gctMs),
      voMm: n(r.voMm),
      cadence: n(r.cadence),
      runPowerW: n(r.runPowerW),
      gapSecPerKm: n(r.gapSecPerKm),
      swolf: n(r.swolf),
      strokesPerLength: n(r.strokesPerLength),
      polarizationIndex: n(r.polarizationIndex),
      elevationM: n(r.elevationM),
      elevationIntervalsM: n(r.elevationIntervalsM),
      elevationSource: r.elevationSource,
      rpe: n(r.rpe),
      sessionRpe: n(r.sessionRpe),
      teAerobic: n(r.teAerobic),
      teAnaerobic: n(r.teAnaerobic),
    })),
  }
}

/** The owner's records for one sport (PR wall data, already cleaned of glitches). */
export async function loadLearnRecords(userId: string, category: LearnRecordCategory): Promise<ApiLearnRecords> {
  const res = await buildRecords(userId)
  return {
    category,
    records: res.records
      .filter((r) => r.category === category && r.allTime)
      .slice(0, 8)
      .map((r) => ({
        id: r.id,
        label: r.label,
        unit: r.unit,
        better: r.better,
        distanceM: r.distanceM ?? null,
        allTime: r.allTime ? { value: r.allTime.value, date: r.allTime.date, activityId: r.allTime.activityId } : null,
        season: r.season ? { value: r.season.value, date: r.season.date } : null,
      })),
  }
}
