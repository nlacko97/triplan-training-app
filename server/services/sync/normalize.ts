import type { RawActivity, RawWellness } from './intervalsIcu'
import type { FitSummary } from './fitSummary'
import type { TrackCorrection } from '~~/shared/track/fix'

/**
 * Pure normalizers — convert sparse intervals.icu payloads into the typed
 * shape we store in `intervals_icu_workouts.payload` and surface to the UI.
 *
 * Keeping these pure (no I/O, no Date.now()) means sync, backfill, and tests
 * all share the same logic.
 */

export const SPORT_TYPES = ['swim', 'bike', 'run', 'strength', 'ski', 'basketball', 'climbing', 'other'] as const
export type SportType = (typeof SPORT_TYPES)[number]

/**
 * Sport lookup tables, keyed by the *normalized* type string (lowercase, with
 * spaces/underscores/hyphens stripped) so intervals.icu's PascalCase
 * (`OpenWaterSwim`), Strava's snake_case and Garmin's free text all collapse
 * to the same key.
 *
 * Deliberately NOT mapped to run: Walk/Hike. They carry run-like distance but
 * at walking pace and HR, which inflates run volume and drags run pace/HR
 * trends. They land in 'other' (a dedicated 'walk' SportType would need every
 * Record<SportType, …> in the UI updated).
 */
const RUN_KEYS = new Set([
  'run',
  'running',
  'trailrun',
  'trailrunning',
  'treadmill',
  'treadmillrun',
  'treadmillrunning',
  'virtualrun',
  'indoorrun',
  'indoorrunning',
  'trackrun',
  'trackrunning',
])
const BIKE_KEYS = new Set([
  'ride',
  'bike',
  'biking',
  'cycling',
  'cycle',
  'roadbike',
  'roadcycling',
  'gravel',
  'gravelride',
  'gravelbike',
  'gravelcycling',
  'mountainbike',
  'mountainbikeride',
  'mountainbiking',
  'mtb',
  'emountainbikeride',
  'virtualride',
  'ebike',
  'ebikeride',
  'indoorcycling',
  'indoorride',
  'trackcycling',
  'velomobile',
  'handcycle',
  'trainer',
  'turbo',
])
const SWIM_KEYS = new Set([
  'swim',
  'swimming',
  'openwater',
  'openwaterswim',
  'openwaterswimming',
  'pool',
  'poolswim',
  'poolswimming',
  'lapswimming',
])
const STRENGTH_KEYS = new Set([
  'strength',
  'strengthtraining',
  'weighttraining',
  'weights',
  'gym',
  'workout',
  'crossfit',
  'hiit',
])
const SKI_KEYS = new Set([
  'ski',
  'skiing',
  'alpineski',
  'alpineskiing',
  'backcountryski',
  'backcountryskiing',
  'nordicski',
  'nordicskiing',
  'crosscountryski',
  'crosscountryskiing',
  'rollerski',
  'snowboard',
  'snowboarding',
  'snowsport',
  'wintersports',
])
const BASKETBALL_KEYS = new Set(['basketball'])
const CLIMBING_KEYS = new Set([
  'climbing',
  'rockclimbing',
  'bouldering',
  'sportclimbing',
  'indoorclimbing',
])

/** Lowercase and strip separators: `Open_Water Swim` → `openwaterswim`. */
export function normalizeSportKey(type: unknown): string {
  return String(type ?? '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
}

export function determineSport(raw: Pick<RawActivity, 'type'>): SportType {
  const key = normalizeSportKey(raw.type)
  if (RUN_KEYS.has(key)) return 'run'
  if (BIKE_KEYS.has(key)) return 'bike'
  if (SWIM_KEYS.has(key)) return 'swim'
  if (STRENGTH_KEYS.has(key)) return 'strength'
  if (SKI_KEYS.has(key)) return 'ski'
  if (BASKETBALL_KEYS.has(key)) return 'basketball'
  if (CLIMBING_KEYS.has(key)) return 'climbing'
  // Walk, Hike, Yoga, Rowing, StairStepper, Elliptical, Kayaking,
  // StandUpPaddling, Transition, …
  return 'other'
}

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    if (Number.isFinite(n)) return n
  }
  return null
}

function str(v: unknown): string | null {
  if (typeof v === 'string' && v.trim() !== '') return v.trim()
  return null
}

function bool(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v
  return null
}

/** RPE on the 1–10 Borg CR10 scale; anything outside that range is rejected. */
function rpe(v: unknown): number | null {
  const n = num(v)
  if (n === null || n < 1 || n > 10) return null
  return n
}

/** `icu_hr_zone_times` / `pace_zone_times`: plain seconds-per-zone arrays. */
function secondsArray(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length === 0) return null
  return v.map((x) => num(x) ?? 0)
}

export type ZoneTime = { id: string; secs: number }

/** `icu_zone_times`: power zones as `[{ id: 'Z1', secs }, …, { id: 'SS', secs }]`. */
function zoneTimes(v: unknown): ZoneTime[] | null {
  if (!Array.isArray(v) || v.length === 0) return null
  const out: ZoneTime[] = []
  for (const z of v) {
    if (!z || typeof z !== 'object') continue
    const rec = z as Record<string, unknown>
    const id = str(rec.id)
    const secs = num(rec.secs)
    if (id !== null && secs !== null) out.push({ id, secs })
  }
  return out.length ? out : null
}

/**
 * Normalized activity shape used by the calendar/stats/detail pages. Stored
 * as-is in `intervals_icu_workouts.payload` so we don't need to refetch from
 * intervals.icu to render.
 */
export type Activity = {
  externalId: string
  /** 'garmin' = Garmin Connect direct (server/services/garmin/normalize.ts → normalizeGarminActivity). */
  source: 'intervals.icu' | 'garmin'
  sport: SportType
  rawSport: string | null
  title: string
  description: string | null
  date: string // YYYY-MM-DD local
  startTime: string | null // ISO local
  durationSec: number | null
  movingTimeSec: number | null
  elapsedTimeSec: number | null
  distanceM: number | null
  /** The watch's own distance when a track correction replaced `distanceM` (shared/track/fix.ts). */
  distanceDeviceM?: number | null
  /** Set when `distanceM` / pace come from laps counted on a 400 m track. */
  trackCorrection?: TrackCorrection | null
  /** Watch (FIT total_ascent) when available, else intervals' estimate. */
  elevationGainM: number | null
  elevationLossM: number | null
  elevationSource: 'device' | 'intervals' | null
  /** intervals.icu's own figure, kept for comparison (over-reads flat runs). */
  elevationGainIntervalsM: number | null
  // Heart rate
  avgHr: number | null
  maxHr: number | null
  hrLoad: number | null
  // Power
  avgPower: number | null
  weightedAvgPower: number | null
  powerLoad: number | null
  // Pace
  avgSpeed: number | null // m/s
  paceSecondsPerKm: number | null
  gradeAdjustedPaceSecondsPerKm: number | null
  // Cadence
  avgCadence: number | null
  // Running dynamics (Garmin watch / HRM pod). Null for other sports and for
  // runs recorded without the sensor (dynamics start 2026-07 for this athlete).
  groundContactMs: number | null
  /** Left-foot share of ground contact, % (50 = symmetric). */
  groundContactBalancePct: number | null
  verticalOscillationMm: number | null
  /** Vertical oscillation ÷ step length, %. Lower is more economical. */
  verticalRatioPct: number | null
  stepLengthM: number | null
  /** Watch running power (FIT lap average, time-weighted). intervals.icu sends none for runs. */
  runPowerW: number | null
  // Garmin / Firstbeat device metrics (from the FIT session)
  trainingEffectAerobic: number | null // 0–5
  trainingEffectAnaerobic: number | null // 0–5
  primaryBenefit: number | null
  estSweatLossMl: number | null
  avgRespirationBpm: number | null
  avgTempC: number | null
  // Swim (from FIT lengths): per-length averages
  swimStrokesPerLength: number | null
  swimSecPerLength: number | null
  swolf: number | null
  swimPoolLengthM: number | null
  // Load + form
  trainingLoad: number | null
  intensity: number | null
  atl: number | null
  ctl: number | null
  tsb: number | null
  // Threshold context at the time of the activity (intervals.icu)
  ftpAtTime: number | null // icu_ftp — the FTP setting used for this ride
  estimatedFtp: number | null // icu_pm_ftp — eFTP from the power model
  wPrime: number | null // icu_w_prime, J
  lthr: number | null
  // Quality / durability
  decoupling: number | null // aerobic decoupling, %
  efficiencyFactor: number | null // NP (or GAP speed) ÷ avg HR
  polarizationIndex: number | null
  // Time in zones (seconds per zone, as configured in intervals.icu)
  hrZoneTimesSec: number[] | null
  powerZoneTimesSec: ZoneTime[] | null
  paceZoneTimesSec: number[] | null
  // Other
  calories: number | null
  perceivedExertion: number | null // RPE 1–10
  sessionRpe: number | null // RPE × minutes (load units), NOT an RPE
  feel: number | null
  // Flags
  isRace: boolean | null
  isTrainer: boolean | null
  // Metadata
  device: string | null
  sourceApp: string | null
  syncedAt: string
}

function pctToFraction(v: number | null): number | null {
  if (v === null || v <= 0) return null
  return v > 3 ? Math.round(v * 10) / 1000 : v
}

function dynamics(sport: SportType, raw: RawActivity, fit?: FitSummary | null) {
  const none = {
    groundContactMs: null,
    groundContactBalancePct: null,
    verticalOscillationMm: null,
    verticalRatioPct: null,
    stepLengthM: null,
    runPowerW: null,
  }
  if (sport !== 'run') return none
  const f = fit?.status === 'ok' ? fit.runForm : null
  const round = (v: number | null, d: number) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d)
  const stepMm = num(raw.average_step_length)
  return {
    groundContactMs: round(num(raw.average_stance_time) ?? f?.groundContactMs ?? null, 0),
    groundContactBalancePct: round(num(raw.average_stance_time_balance) ?? f?.groundContactBalancePct ?? null, 1),
    verticalOscillationMm: round(num(raw.average_vertical_oscillation) ?? f?.verticalOscillationMm ?? null, 1),
    verticalRatioPct: round(num(raw.average_vertical_ratio) ?? f?.verticalRatioPct ?? null, 2),
    stepLengthM: stepMm !== null ? round(stepMm / 1000, 3) : (f?.stepLengthM ?? null),
    runPowerW: runPower(fit),
  }
}

export function runPower(fit?: FitSummary | null): number | null {
  if (fit?.status !== 'ok' || !fit.laps) return null
  let sum = 0
  let sec = 0
  for (const l of fit.laps) {
    if (l.avgPower === null || !l.timerSec) continue
    sum += l.avgPower * l.timerSec
    sec += l.timerSec
  }
  return sec > 0 ? Math.round(sum / sec) : null
}

function deviceMetrics(raw: RawActivity, fit?: FitSummary | null) {
  const f = fit?.status === 'ok' && (fit.version ?? 1) >= 2 ? fit : null
  return {
    trainingEffectAerobic: f?.trainingEffectAerobic ?? null,
    trainingEffectAnaerobic: f?.trainingEffectAnaerobic ?? null,
    primaryBenefit: f?.primaryBenefit ?? null,
    estSweatLossMl: f?.estSweatLossMl ?? null,
    avgRespirationBpm: f?.avgRespirationBpm ?? null,
    avgTempC: f?.avgTempC ?? num(raw.average_temp),
  }
}

export function swimLengths(sport: SportType, fit?: FitSummary | null) {
  const none = { swimStrokesPerLength: null, swimSecPerLength: null, swolf: null, swimPoolLengthM: null }
  if (sport !== 'swim' || fit?.status !== 'ok' || !fit.swim) return none
  // Drill / kick lengths log no strokes and other strokes aren't comparable; only counted freestyle lengths feed SWOLF.
  const counted = fit.swim.lengths.filter(
    (l) => l.strokes !== null && l.strokes > 0 && (l.stroke === null || l.stroke === 'freestyle'),
  )
  if (counted.length < 4) return none
  const n = counted.length
  const strokes = counted.reduce((a, l) => a + (l.strokes ?? 0), 0) / n
  const sec = counted.reduce((a, l) => a + l.sec, 0) / n
  return {
    swimStrokesPerLength: Math.round(strokes * 10) / 10,
    swimSecPerLength: Math.round(sec * 10) / 10,
    swolf: Math.round(strokes + sec),
    swimPoolLengthM: fit.swim.poolLengthM,
  }
}

function elevation(raw: RawActivity, fit?: FitSummary | null) {
  const icuGain = num(raw.total_elevation_gain)
  const icuLoss = num(raw.total_elevation_loss)
  const device = fit?.status === 'ok' && fit.totalAscentM !== null ? fit : null
  return {
    elevationGainM: device ? device.totalAscentM : icuGain,
    elevationLossM: device ? device.totalDescentM : icuLoss,
    elevationSource: device ? ('device' as const) : icuGain !== null ? ('intervals' as const) : null,
    elevationGainIntervalsM: icuGain,
  }
}

function metersPerSecondToSecPerKm(mps: number | null): number | null {
  if (!mps || mps <= 0) return null
  return 1000 / mps
}

function normalizeCadence(sport: SportType, raw: number | null): number | null {
  if (raw === null || raw <= 0) return null
  // intervals.icu often returns single-leg cadence for run (~80) — double to
  // match Garmin/Strava conventions (~160-180 spm).
  if (sport === 'run' && raw < 120) return raw * 2
  return raw
}

export function normalizeActivity(raw: RawActivity, syncedAtIso: string, fit?: FitSummary | null): Activity {
  const sport = determineSport(raw)
  const movingTime = num(raw.moving_time)
  const elapsedTime = num(raw.elapsed_time)
  const duration = movingTime ?? elapsedTime ?? null
  const startLocal = str(raw.start_date_local) ?? str(raw.start_date)
  const date = startLocal?.split('T')[0] ?? ''
  const rawCadence = num(raw.average_cadence)

  return {
    externalId: String(raw.id),
    source: 'intervals.icu',
    sport,
    rawSport: str(raw.type),
    title: str(raw.name) ?? `${sport.charAt(0).toUpperCase()}${sport.slice(1)} workout`,
    description: str(raw.description),
    date,
    startTime: startLocal,
    durationSec: duration,
    movingTimeSec: movingTime,
    elapsedTimeSec: elapsedTime,
    distanceM: num(raw.distance),
    ...elevation(raw, fit),
    avgHr: num(raw.average_heartrate),
    maxHr: num(raw.max_heartrate),
    hrLoad: num(raw.hr_load),
    avgPower: num(raw.icu_average_watts),
    weightedAvgPower: num(raw.icu_weighted_avg_watts),
    powerLoad: num(raw.power_load),
    avgSpeed: num(raw.average_speed),
    paceSecondsPerKm: metersPerSecondToSecPerKm(num(raw.average_speed)),
    gradeAdjustedPaceSecondsPerKm: metersPerSecondToSecPerKm(num(raw.gap)),
    avgCadence: normalizeCadence(sport, rawCadence),
    ...dynamics(sport, raw, fit),
    ...deviceMetrics(raw, fit),
    ...swimLengths(sport, fit),
    trainingLoad: num(raw.icu_training_load),
    // intervals sends IF as a percentage (e.g. 67.09); store the conventional
    // fraction (0.67) that every consumer (plan history, effort chart) expects.
    intensity: pctToFraction(num(raw.icu_intensity)),
    atl: num(raw.icu_atl),
    ctl: num(raw.icu_ctl),
    tsb: num(raw.icu_tsb),
    ftpAtTime: num(raw.icu_ftp),
    estimatedFtp: num(raw.icu_pm_ftp),
    wPrime: num(raw.icu_w_prime),
    lthr: num(raw.lthr),
    decoupling: num(raw.decoupling),
    efficiencyFactor: num(raw.icu_efficiency_factor),
    polarizationIndex: num(raw.polarization_index),
    hrZoneTimesSec: secondsArray(raw.icu_hr_zone_times),
    powerZoneTimesSec: zoneTimes(raw.icu_zone_times),
    paceZoneTimesSec: secondsArray(raw.pace_zone_times),
    calories: num(raw.calories),
    // icu_rpe is intervals.icu's own 1–10 field. perceived_exertion is only
    // trusted when it's on the same scale. session_rpe is RPE×minutes and must
    // never be read as an RPE (that was the 70–332 "RPE" bug).
    perceivedExertion: rpe(raw.icu_rpe) ?? rpe(raw.perceived_exertion),
    sessionRpe: num(raw.session_rpe),
    feel: num(raw.feel),
    isRace: bool(raw.race),
    isTrainer: bool(raw.trainer),
    device: str(raw.device_name),
    sourceApp: str(raw.source),
    syncedAt: syncedAtIso,
  }
}

/**
 * Normalized wellness entry — mirrors `intervals_icu_wellness.payload`. We pull
 * the same field set v2 used so health-page logic stays familiar.
 */
export type Wellness = {
  date: string
  readiness: number | null
  sleepScore: number | null
  sleepDurationSec: number | null
  restingHr: number | null
  hrvRmssd: number | null
  stress: number | null
  bodyBattery: number | null
  spo2: number | null
  respiration: number | null
  weightKg: number | null
  bodyFatPct: number | null
  // intervals.icu subjective scales are 1–4. mood: 1 great … 4 grumpy;
  // motivation: 1 extreme … 4 low; soreness/fatigue/stress: 1 low … 4 extreme.
  mood: number | null
  motivation: number | null
  soreness: number | null
  fatigue: number | null
  steps: number | null
  sleepQuality: number | null // 1 great … 4 poor
  hrvSdnn: number | null
  vo2max: number | null
  kcalConsumed: number | null
  // intervals.icu's own fitness model for the day (end-of-day values)
  ctl: number | null
  atl: number | null
  rampRate: number | null
  notes: string | null
  syncedAt: string
}

function pickNumber(entry: RawWellness, keys: string[]): number | null {
  for (const k of keys) {
    const v = num(entry[k])
    if (v !== null) return v
  }
  return null
}

function pickString(entry: RawWellness, keys: string[]): string | null {
  for (const k of keys) {
    const v = str(entry[k])
    if (v !== null) return v
  }
  return null
}

export function normalizeWellness(entry: RawWellness, syncedAtIso: string): Wellness | null {
  const date = pickString(entry, ['id', 'date', 'day', 'wellness_date'])
  if (!date) return null

  return {
    date,
    readiness: pickNumber(entry, ['readiness', 'readiness_score', 'readinessScore']),
    sleepScore: pickNumber(entry, ['sleepScore', 'sleep_score']),
    sleepDurationSec: pickNumber(entry, [
      'sleep_secs',
      'sleepSecs',
      'sleep_seconds',
      'sleep',
    ]),
    restingHr: pickNumber(entry, ['resting_hr', 'restingHR', 'rhr', 'rest_hr']),
    hrvRmssd: pickNumber(entry, ['hrv', 'hrv_rmssd', 'rmssd']),
    hrvSdnn: pickNumber(entry, ['hrvSDNN', 'hrv_sdnn']),
    stress: pickNumber(entry, ['stress', 'stress_score']),
    bodyBattery: pickNumber(entry, ['body_battery', 'bodyBattery']),
    spo2: pickNumber(entry, ['spo2', 'spO2']),
    respiration: pickNumber(entry, ['respiration', 'respiration_rate']),
    weightKg: pickNumber(entry, ['weight', 'weight_kg']),
    bodyFatPct: pickNumber(entry, ['bodyFat', 'body_fat']),
    mood: pickNumber(entry, ['mood']),
    motivation: pickNumber(entry, ['motivation', 'motivation_level']),
    soreness: pickNumber(entry, ['soreness']),
    fatigue: pickNumber(entry, ['fatigue']),
    steps: pickNumber(entry, ['steps']),
    sleepQuality: pickNumber(entry, ['sleepQuality', 'sleep_quality']),
    vo2max: pickNumber(entry, ['vo2max', 'vo2Max']),
    kcalConsumed: pickNumber(entry, ['kcalConsumed', 'kcal_consumed']),
    ctl: pickNumber(entry, ['ctl']),
    atl: pickNumber(entry, ['atl']),
    rampRate: pickNumber(entry, ['rampRate', 'ramp_rate']),
    notes: pickString(entry, ['comments', 'note', 'notes']),
    syncedAt: syncedAtIso,
  }
}
