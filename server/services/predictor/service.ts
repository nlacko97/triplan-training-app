import { and, asc, desc, eq, inArray, lt } from 'drizzle-orm'
import { useDb, schema, type Db } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { addDays, differenceInCalendarDays, isoDate, parseISO } from '../plan/date'
import { loadFitnessSeries, projectFitness } from '../insights/fitness'
import {
  deriveActualsFromActivities,
  distanceWeight,
  learnCalibration,
  type DerivedRace,
  type RaceActivity,
} from './actuals'
import { flatProfile, legDistances, meanElevation, syntheticProfile, effectiveDistanceKey } from './course'
import { DEFAULT_TRANSITIONS, buildFuelPlan, predictRace, sensitivity } from './model'
import type {
  BacktestRow,
  CourseProfile,
  LegCalibration,
  Prediction,
  PredictionResponse,
  PredictorInputs,
  PredictorSettings,
  RaceDistanceKey,
  ScenarioKey,
} from './types'

/**
 * Race predictor — DB-facing orchestration. Resolves thresholds / CTL /
 * durability / courses / past-race calibration, then hands plain numbers to
 * the pure model in ./model.
 */

type RaceRow = typeof schema.races.$inferSelect

export const DEFAULTS = {
  // In-aero CdA measured for the calibration athlete (Zell 70.3: whole-ride 0.259 incl. upright).
  cda: 0.22,
  uprightCdaDelta: 0.07,
  crr: 0.0045,
  bikeMassKg: 9,
  riderMassKg: 72,
  spinoutKmh: 60,
  climbBoost: 0.07,
  temperatureC: 22,
  openWaterPenaltySec: 5,
  sweatSodiumMgPerL: 560,
  ftpWatts: 200,
  cssSecPer100m: 120,
  runThresholdSecPerKm: 330,
  ctl: 60,
} as const

const CARBS: Record<Exclude<RaceDistanceKey, 'custom'>, { bike: number; run: number }> = {
  sprint: { bike: 45, run: 30 },
  olympic: { bike: 60, run: 45 },
  '70.3': { bike: 75, run: 60 },
  ironman: { bike: 80, run: 65 },
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const pick = <T>(...vals: Array<T | null | undefined>): T | null => {
  for (const v of vals) if (v !== null && v !== undefined) return v
  return null
}

function isMissingTable(err: unknown): boolean {
  let e: unknown = err
  for (let i = 0; i < 4 && e; i++) {
    if ((e as { code?: string }).code === '42P01') return true
    e = (e as { cause?: unknown }).cause
  }
  return false
}

/* ───────────────────────── data loaders ───────────────────────── */

export async function loadRaceActivities(db: Db, userId: string, date: string): Promise<RaceActivity[]> {
  const rows = await db.query.intervalsIcuWorkouts.findMany({
    where: and(userLiveWorkouts(userId), eq(schema.intervalsIcuWorkouts.workoutDate, date)),
  })
  return rows.map((r) => {
    const p = r.payload as Record<string, unknown>
    return {
      sport: str(p.sport) ?? r.sportType ?? 'other',
      startTime: str(p.startTime),
      elapsedSec: num(p.elapsedTimeSec) ?? num(p.durationSec),
      movingSec: num(p.movingTimeSec),
      distanceM: num(p.distanceM),
      elevationGainM: num(p.elevationGainM),
      avgPower: num(p.avgPower),
      weightedAvgPower: num(p.weightedAvgPower),
      ftpAtTime: num(p.ftpAtTime),
      ctl: num(p.ctl),
      isRace: p.isRace === true,
    }
  })
}

type StoredCourses = { bike: CourseProfile | null; run: CourseProfile | null }

export async function loadStoredCourses(db: Db, raceIds: number[]): Promise<Map<number, StoredCourses>> {
  const out = new Map<number, StoredCourses>()
  if (!raceIds.length) return out
  try {
    const rows = await db.select().from(schema.raceCourses).where(inArray(schema.raceCourses.raceId, raceIds))
    for (const r of rows) {
      const cur = out.get(r.raceId) ?? { bike: null, run: null }
      cur[r.leg] = r.profile
      out.set(r.raceId, cur)
    }
  } catch (err) {
    if (!isMissingTable(err)) throw err // table not migrated yet → fall back to flat/synthetic
  }
  return out
}

/** Median bike durability index from cached durability records (no network). */
async function loadDurabilityIndex(db: Db, userId: string): Promise<number | null> {
  try {
    const { listDurabilityCandidates, loadDurabilityCache } = await import('../durability/store')
    const { toPoint } = await import('../durability/summary')
    const to = isoDate(new Date())
    const from = isoDate(addDays(parseISO(to), -150))
    const cands = (await listDurabilityCandidates(db, userId, from, to)).filter((c) => c.sport === 'bike')
    if (!cands.length) return null
    const cache = await loadDurabilityCache(db, userId, cands.map((c) => c.externalId))
    if (!cache.available) return null
    const vals = cands
      .map((c) => toPoint(c, cache.records.get(c.externalId)).durabilityIndex)
      .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0)
      .sort((a, b) => a - b)
    if (vals.length < 2) return null
    const m = vals[vals.length >> 1]!
    return Math.max(0.5, Math.min(1, m))
  } catch {
    return null
  }
}

/** Race-day CTL: held fitness with a taper (load → 45 % over 14 days), from the live series. */
async function projectedRaceCtl(userId: string, raceDate: string): Promise<{ ctl: number; current: number } | null> {
  const today = isoDate(new Date())
  const series = await loadFitnessSeries(userId, isoDate(addDays(parseISO(today), -14)), today)
  const last = series[series.length - 1]
  if (!last) return null
  if (raceDate <= today) return { ctl: last.ctl, current: last.ctl }
  const taperStart = parseISO(raceDate).getTime() - 14 * 86_400_000
  const raceMs = parseISO(raceDate).getTime()
  const hold = Math.max(...series.map((p) => p.ctl)) * 0.97 // assume fitness is held, not grown
  const loadFor = (d: string) => {
    const t = parseISO(d).getTime()
    if (t <= taperStart) return Math.min(hold, Math.max(last.ctl, hold * 0.9))
    const frac = Math.min(1, (t - taperStart) / Math.max(1, raceMs - taperStart))
    return Math.min(hold, last.ctl) * (1 - 0.55 * frac)
  }
  const proj = projectFitness({ seed: last, endDate: raceDate, loadForDate: loadFor })
  return { ctl: proj[proj.length - 1]?.ctl ?? last.ctl, current: last.ctl }
}

/* ───────────────────────── input resolution ───────────────────────── */

type AthleteCtx = {
  ftp: number | null
  css: number | null
  runThr: number | null
  /** Latest pending, medium/high-confidence detected run threshold (s/km). */
  detectedRunThr: number | null
  weightKg: number | null
}

export type ResolveArgs = {
  race: Pick<RaceRow, 'distance' | 'customDistances'>
  athlete: AthleteCtx
  settings: PredictorSettings
  ctl: number | null
  ctlSource: string
  durability: number | null
  /** Past-race overrides (ftp at the time, official transitions). */
  derived?: DerivedRace | null
  transitionsFromHistory?: { t1: number; t2: number } | null
  altitudeM: number
  calibration: LegCalibration
}

export function resolveInputs(a: ResolveArgs): { inputs: PredictorInputs; provenance: Record<string, string> } {
  const s = a.settings
  const prov: Record<string, string> = {}
  const dist = a.race.distance as RaceDistanceKey
  const legs = legDistances(dist, a.race.customDistances)
  const key = effectiveDistanceKey(dist, legs.bikeM, legs.runM)

  const fromRace = a.derived?.ftpAtTime ?? null
  const ftp = pick(s.ftpWatts, fromRace, a.athlete.ftp) ?? DEFAULTS.ftpWatts
  prov.ftp = s.ftpWatts ? 'override' : fromRace ? 'FTP at race time' : a.athlete.ftp ? 'athlete metrics' : 'default'
  const css = pick(s.cssSecPer100m, a.athlete.css) ?? DEFAULTS.cssSecPer100m
  prov.css = s.cssSecPer100m ? 'override' : a.athlete.css ? 'athlete metrics' : 'default'
  // A pending detected threshold that's FASTER than the stored one wins: stored
  // run thresholds go stale upward (5:10 stored vs 4:46 detected) and the
  // whole run leg scales with this number.
  const detectedRun = a.athlete.detectedRunThr
  const useDetected = !s.runThresholdSecPerKm && detectedRun !== null && (a.athlete.runThr === null || detectedRun < a.athlete.runThr)
  const thr = pick(s.runThresholdSecPerKm, useDetected ? detectedRun : null, a.athlete.runThr) ?? DEFAULTS.runThresholdSecPerKm
  prov.runThreshold = s.runThresholdSecPerKm
    ? 'override'
    : useDetected
      ? 'detected from recent runs (pending in Settings → Metrics)'
      : a.athlete.runThr
        ? 'athlete metrics'
        : 'default'
  const ctl = pick(s.ctl, a.ctl) ?? DEFAULTS.ctl
  prov.ctl = s.ctl ? 'override' : a.ctl !== null ? a.ctlSource : 'default'
  const dur = pick(s.durabilityIndex, a.durability)
  prov.durability = s.durabilityIndex != null ? 'override' : a.durability !== null ? 'durability module (median bike index)' : 'not available (neutral)'
  const trans = a.transitionsFromHistory
  const t1 = pick(s.t1Sec, trans?.t1) ?? DEFAULT_TRANSITIONS[key].t1
  const t2 = pick(s.t2Sec, trans?.t2) ?? DEFAULT_TRANSITIONS[key].t2
  prov.transitions = s.t1Sec != null || s.t2Sec != null ? 'override' : trans ? 'past race actuals' : 'defaults'
  prov.mass = a.athlete.weightKg || s.riderMassKg ? 'athlete profile' : 'default'
  prov.cda = s.cda != null ? 'override' : 'default (in-aero 0.22)'

  const inputs: PredictorInputs = {
    distance: dist,
    swimM: legs.swimM,
    bikeM: legs.bikeM,
    runM: legs.runM,
    ftpWatts: ftp,
    cssSecPer100m: css,
    runThresholdSecPerKm: thr,
    ctl,
    durabilityIndex: dur,
    riderMassKg: pick(s.riderMassKg, a.athlete.weightKg) ?? DEFAULTS.riderMassKg,
    bikeMassKg: s.bikeMassKg ?? DEFAULTS.bikeMassKg,
    cda: s.cda ?? DEFAULTS.cda,
    uprightCdaDelta: s.uprightCdaDelta ?? DEFAULTS.uprightCdaDelta,
    crr: s.crr ?? DEFAULTS.crr,
    temperatureC: s.temperatureC ?? DEFAULTS.temperatureC,
    altitudeM: s.altitudeM ?? a.altitudeM,
    wetsuit: s.wetsuit ?? true,
    openWaterPenaltySec: s.openWaterPenaltySec ?? DEFAULTS.openWaterPenaltySec,
    spinoutKmh: s.spinoutKmh ?? DEFAULTS.spinoutKmh,
    climbBoost: s.climbBoost ?? DEFAULTS.climbBoost,
    bikeIf: s.bikeIf ?? null,
    t1Sec: t1,
    t2Sec: t2,
    carbsPerHourBike: s.carbsPerHourBike ?? CARBS[key].bike,
    carbsPerHourRun: s.carbsPerHourRun ?? CARBS[key].run,
    sweatRateLPerHour: s.sweatRateLPerHour ?? null,
    sweatSodiumMgPerL: s.sweatSodiumMgPerL ?? DEFAULTS.sweatSodiumMgPerL,
    calibration: a.calibration,
  }
  return { inputs, provenance: prov }
}

/* ───────────────────────── orchestration ───────────────────────── */

const bikeRun = (l: { bikeM: number; runM: number }): [number, number] => [l.bikeM, l.runM]

const UNCAL: LegCalibration = { swim: 1, bike: 1, run: 1 }

function courseFor(
  stored: StoredCourses | undefined,
  leg: 'bike' | 'run',
  distanceM: number,
  derived: DerivedRace | null,
): CourseProfile {
  const s = stored?.[leg]
  if (s) return s
  const act = leg === 'bike' ? derived?.bike : derived?.run
  if (act?.elevationGainM && act.elevationGainM > 10) return syntheticProfile(distanceM, act.elevationGainM)
  return flatProfile(distanceM)
}

type PastEval = {
  race: RaceRow
  derived: DerivedRace
  inputs: PredictorInputs
  courses: { bike: CourseProfile; run: CourseProfile }
  uncal: Prediction
}

async function evaluatePastRaces(
  db: Db,
  userId: string,
  races: RaceRow[],
  athlete: AthleteCtx,
  settings: PredictorSettings,
  durability: number | null,
  stored: Map<number, StoredCourses>,
): Promise<PastEval[]> {
  const out: PastEval[] = []
  for (const race of races) {
    const legs = legDistances(race.distance as RaceDistanceKey, race.customDistances)
    const acts = await loadRaceActivities(db, userId, race.raceDate)
    const derived = deriveActualsFromActivities(acts, legs)
    if (!derived) continue
    const courses = {
      bike: courseFor(stored.get(race.id), 'bike', legs.bikeM, derived),
      run: courseFor(stored.get(race.id), 'run', legs.runM, derived),
    }
    const { inputs } = resolveInputs({
      race,
      athlete,
      settings: { ...settings, actualSplits: undefined, bikeIf: null },
      ctl: derived.ctl,
      ctlSource: 'race-day activity CTL',
      durability,
      derived,
      altitudeM: meanElevation(courses.bike),
      calibration: UNCAL,
    })
    // Back-test with the transitions the athlete actually took only when that is
    // the point of the test; the model itself predicts with defaults.
    out.push({ race, derived, inputs, courses, uncal: predictRace(inputs, courses) })
  }
  return out
}

function backtestRow(e: PastEval, factors: LegCalibration): BacktestRow {
  const a = e.derived.splits
  const p = e.uncal
  const cal = (sec: number, f: number) => Math.round(sec * f)
  const swimCal = p.swim.timeSec * factors.swim
  const bikeCal = p.bike.timeSec * factors.bike
  const runCal = p.run.timeSec * factors.run
  const totalPred = p.totalSec
  const totalCal = swimCal + p.t1Sec + bikeCal + p.t2Sec + runCal
  return {
    raceId: e.race.id,
    raceName: e.race.name,
    raceDate: e.race.raceDate,
    distance: e.race.distance as RaceDistanceKey,
    swim: { predictedSec: Math.round(p.swim.timeSec), calibratedSec: cal(swimCal, 1), actualSec: a.swimSec ?? null },
    t1: { predictedSec: Math.round(p.t1Sec), calibratedSec: Math.round(p.t1Sec), actualSec: a.t1Sec ?? null },
    bike: { predictedSec: Math.round(p.bike.timeSec), calibratedSec: Math.round(bikeCal), actualSec: a.bikeSec ?? null },
    t2: { predictedSec: Math.round(p.t2Sec), calibratedSec: Math.round(p.t2Sec), actualSec: a.t2Sec ?? null },
    run: { predictedSec: Math.round(p.run.timeSec), calibratedSec: Math.round(runCal), actualSec: a.runSec ?? null },
    total: { predictedSec: Math.round(totalPred), calibratedSec: Math.round(totalCal), actualSec: a.totalSec ?? null },
    actualSource: a.source ?? null,
    courseSource: { bike: e.courses.bike.source, run: e.courses.run.source },
  }
}

export class PredictorError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message)
    this.name = 'PredictorError'
  }
}

export async function buildPrediction(
  userId: string,
  raceId: number,
  settings: PredictorSettings = {},
): Promise<PredictionResponse> {
  const db = useDb()
  const race = await db.query.races.findFirst({
    where: and(eq(schema.races.id, raceId), eq(schema.races.userId, userId)),
  })
  if (!race) throw new PredictorError('Race not found', 404)

  const [metricsRow, profileRow, runSuggestion] = await Promise.all([
    db.query.athleteMetrics.findFirst({ where: eq(schema.athleteMetrics.userId, userId) }),
    db.query.athleteProfiles.findFirst({ where: eq(schema.athleteProfiles.userId, userId) }),
    db.query.thresholdSuggestions
      .findFirst({
        where: and(
          eq(schema.thresholdSuggestions.userId, userId),
          eq(schema.thresholdSuggestions.metric, 'run_threshold_pace'),
          eq(schema.thresholdSuggestions.status, 'pending'),
          inArray(schema.thresholdSuggestions.confidence, ['high', 'medium']),
        ),
        orderBy: [desc(schema.thresholdSuggestions.createdAt)],
      })
      .catch(() => undefined),
  ])
  const m = metricsRow?.payload ?? {}
  const athlete: AthleteCtx = {
    ftp: num(m.ftpWatts),
    css: num(m.cssSecondsPer100m),
    runThr: num(m.thresholdPacePerKmSeconds),
    detectedRunThr: runSuggestion ? num(runSuggestion.proposedValue) : null,
    weightKg: num(profileRow?.payload?.weightKg),
  }

  const today = isoDate(new Date())
  const isPast = race.raceDate < today
  const durability = await loadDurabilityIndex(db, userId)

  // Other past races → calibration + back-test table.
  const pastRaces = await db.query.races.findMany({
    where: and(eq(schema.races.userId, userId), lt(schema.races.raceDate, today)),
    orderBy: [asc(schema.races.raceDate)],
  })
  const stored = await loadStoredCourses(
    db,
    [...new Set([race.id, ...pastRaces.map((r) => r.id)])],
  )
  const evals = await evaluatePastRaces(db, userId, pastRaces, athlete, settings, durability, stored)

  const bucketOf = (r: RaceRow) =>
    effectiveDistanceKey(r.distance as RaceDistanceKey, ...bikeRun(legDistances(r.distance as RaceDistanceKey, r.customDistances)))
  const learn = (list: PastEval[], target: string) =>
    learnCalibration(
      list.map((e) => ({
        w: distanceWeight(bucketOf(e.race), target),
        swim: [e.uncal.swim.timeSec, e.derived.splits.swimSec ?? null] as [number, number | null],
        bike: [e.uncal.bike.timeSec, e.derived.splits.bikeSec ?? null] as [number, number | null],
        run: [e.uncal.run.timeSec, e.derived.splits.runSec ?? null] as [number, number | null],
      })),
    )
  const others = evals.filter((e) => e.race.id !== race.id)
  const factorsForRace = learn(others, effectiveDistanceKey(race.distance as RaceDistanceKey, ...bikeRun(legDistances(race.distance as RaceDistanceKey, race.customDistances))))
  const apply = settings.applyCalibration !== false
  const calibration = apply ? factorsForRace : UNCAL

  // This race's own actuals (when it is in the past).
  const own = evals.find((e) => e.race.id === race.id) ?? null
  const legs = legDistances(race.distance as RaceDistanceKey, race.customDistances)
  const courses = {
    bike: courseFor(stored.get(race.id), 'bike', legs.bikeM, own?.derived ?? null),
    run: courseFor(stored.get(race.id), 'run', legs.runM, own?.derived ?? null),
  }

  const ctlInfo = own?.derived.ctl != null && isPast ? null : await projectedRaceCtl(userId, race.raceDate)
  const key = effectiveDistanceKey(race.distance as RaceDistanceKey, legs.bikeM, legs.runM)
  // Transitions: same-distance history if any, else the most recent 70.3+ race
  // (never below the distance default — an Ironman T1 is not shorter than a 70.3's).
  const withTrans = others.filter((e) => e.derived.splits.t1Sec && e.derived.splits.t2Sec)
  const sameTrans = withTrans.filter((e) => bucketOf(e.race) === key).at(-1)
  const bigTrans = withTrans.filter((e) => (key === '70.3' || key === 'ironman') && ['70.3', 'ironman'].includes(bucketOf(e.race))).at(-1)
  const tSrc = sameTrans ?? bigTrans
  const histTrans = tSrc
    ? {
        t1Sec: sameTrans ? tSrc.derived.splits.t1Sec! : Math.max(DEFAULT_TRANSITIONS[key].t1, tSrc.derived.splits.t1Sec!),
        t2Sec: sameTrans ? tSrc.derived.splits.t2Sec! : Math.max(DEFAULT_TRANSITIONS[key].t2, tSrc.derived.splits.t2Sec!),
      }
    : null
  const { inputs, provenance } = resolveInputs({
    race,
    athlete,
    settings,
    ctl: own?.derived.ctl != null && isPast ? own.derived.ctl : (ctlInfo?.ctl ?? null),
    ctlSource: own?.derived.ctl != null && isPast ? 'race-day activity CTL' : 'projected race-day CTL (taper)',
    durability,
    derived: isPast ? own?.derived : null,
    transitionsFromHistory: histTrans ? { t1: histTrans.t1Sec!, t2: histTrans.t2Sec! } : null,
    altitudeM: meanElevation(courses.bike),
    calibration,
  })

  const scenarios = {
    optimistic: predictRace(inputs, courses, 'optimistic'),
    likely: predictRace(inputs, courses, 'likely'),
    conservative: predictRace(inputs, courses, 'conservative'),
  } satisfies Record<ScenarioKey, Prediction>

  const warnings: string[] = []
  if (courses.bike.source === 'default') warnings.push('No bike GPX uploaded: using a flat course. Upload the course GPX for gradient-aware power and splits.')
  if (courses.run.source === 'default') warnings.push('No run GPX uploaded: using a flat course.')
  if (!athlete.ftp && !settings.ftpWatts) warnings.push('No FTP in your metrics: using a placeholder.')
  if (!athlete.runThr && !settings.runThresholdSecPerKm) warnings.push('No run threshold pace in your metrics: using a placeholder.')
  if (!athlete.css && !settings.cssSecPer100m && legs.swimM > 0) warnings.push('No CSS in your metrics: using a placeholder.')
  if (apply && others.length === 0) warnings.push('No other past race with activity data to calibrate against: predictions use population defaults.')
  if (!isPast && inputs.ctl && ctlInfo && differenceInCalendarDays(parseISO(race.raceDate), new Date()) > 120 && settings.ctl == null) {
    warnings.push(`Race is ${Math.round(differenceInCalendarDays(parseISO(race.raceDate), new Date()) / 30)} months out: CTL ${Math.round(inputs.ctl)} assumes today's fitness is held. Set a planned race-day CTL to model your build.`)
  }
  if (!isPast && ctlInfo && ctlInfo.ctl < ctlInfo.current - 8) warnings.push('Projected race-day CTL is well below current: the taper window is long.')

  return {
    race: { id: race.id, name: race.name, distance: race.distance as RaceDistanceKey, raceDate: race.raceDate, location: race.location },
    isPast,
    inputs,
    provenance,
    courses: { bike: courses.bike, run: courses.run, swimM: legs.swimM },
    scenarios,
    fuel: buildFuelPlan(scenarios.likely, inputs),
    sensitivity: sensitivity(inputs, courses),
    calibration: {
      factors: factorsForRace,
      basedOn: others.map((e) => `${e.race.name} (${e.race.raceDate})`),
      applied: apply,
    },
    // Out-of-sample: each race is calibrated only from the OTHER races, so the
    // table shows how the model would actually have done beforehand.
    backtest: evals.map((e) => backtestRow(e, learn(evals.filter((o) => o.race.id !== e.race.id), bucketOf(e.race)))),
    settings,
    integrations: {
      durability: durability !== null ? 'available' : 'unavailable',
      thresholdSuggestions: [],
    },
    warnings,
  }
}

