import type { ComputedLoad, LoadSport } from '~~/shared/load'
import type { GarminDay } from '~~/shared/types/garmin'
import { runPower, swimLengths, type Activity, type Wellness, type ZoneTime } from '../sync/normalize'
import type { FitSummary } from '../sync/fitSummary'

export type { GarminDay }

/**
 * Garmin JSON → app shapes. Field names verified against real Personal API
 * responses (Oct 2026); everything is read defensively because Garmin omits
 * keys that have no value (no HRV on nights without a watch, no sleep score on
 * naps-only days, …).
 */

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})

/* ───────────────────────── sport mapping ───────────────────────── */

/**
 * Garmin activityType.typeKey → app sport. Mirrors normalize.ts's intervals
 * mapping: walking/hiking are 'other', not 'run'; climbing and strength have
 * their own buckets.
 */
export function garminSport(typeKey: string | null | undefined):
  | 'run' | 'bike' | 'swim' | 'strength' | 'ski' | 'climbing' | 'basketball' | 'other' {
  const k = (typeKey ?? '').toLowerCase()
  if (!k) return 'other'
  if (k.includes('swim')) return 'swim'
  if (k.includes('running') || k === 'track_running' || k === 'treadmill_running') return 'run'
  if (k.includes('cycling') || k.includes('biking') || k.includes('ride') || k === 'bmx') return 'bike'
  if (k.includes('strength') || k.includes('weight') || k === 'hiit' || k === 'pilates') return 'strength'
  if (k.includes('ski') || k.includes('snowboard')) return 'ski'
  if (k.includes('climb') || k.includes('boulder')) return 'climbing'
  if (k.includes('basketball')) return 'basketball'
  return 'other'
}

/** Sport family the load engine models. */
export function loadSport(typeKey: string | null | undefined): LoadSport {
  const s = garminSport(typeKey)
  return s === 'run' || s === 'bike' || s === 'swim' ? s : 'other'
}

/* ───────────────────────── activities ───────────────────────── */

/** The summary fields the load engine and parity checks need. */
export function activityLoadFields(summary: Record<string, unknown>) {
  return {
    movingSec: num(summary.movingDuration) ?? num(summary.duration) ?? 0,
    elapsedSec: num(summary.elapsedDuration),
    distanceM: num(summary.distance),
    normalizedPowerW: num(summary.normPower),
    avgPowerW: num(summary.avgPower),
    gradeAdjustedSpeedMs: num(summary.avgGradeAdjustedSpeed),
    avgSpeedMs: num(summary.averageSpeed),
    avgHr: num(summary.averageHR),
    garminTrainingLoad: num(summary.activityTrainingLoad),
    garminTss: num(summary.trainingStressScore),
    isRace: obj(summary.eventType).typeKey === 'race',
    isParent: summary.isParent === true,
  }
}

/** Local calendar date of an activity ('2026-10-19 19:09:09' → '2026-10-19'). */
export function activityLocalDate(summary: Record<string, unknown>): string | null {
  const s = str(summary.startTimeLocal)
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null
}

/* ───────────────────────── Activity (app shape) ───────────────────────── */

/** `computed` on garmin_activities: engine output plus sync bookkeeping (see sync.ts GarminComputed). */
type ComputedLike = Partial<ComputedLoad> & { duplicateOf?: string; skipped?: string }

/** Prefix that keeps Garmin ids apart from intervals' `i…` ids in intervals_icu_workouts.external_id. */
export const GARMIN_EXTERNAL_PREFIX = 'g'
export const garminExternalId = (activityId: string | number) => `${GARMIN_EXTERNAL_PREFIX}${activityId}`

const INDOOR = /indoor|virtual|treadmill|trainer/

const round = (v: number | null, d = 0) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d)
const pos = (v: unknown) => {
  const n = num(v)
  return n !== null && n > 0 ? n : null
}

/** Garmin `hrTimeInZone_1..n` / `powerTimeInZone_1..n` → seconds per zone (null when absent). */
function zoneSeconds(summary: Record<string, unknown>, prefix: string): number[] | null {
  const out: number[] = []
  for (let i = 1; i <= 10; i++) {
    const v = num(summary[`${prefix}${i}`])
    if (v === null) break
    out.push(Math.round(v))
  }
  return out.length && out.some((v) => v > 0) ? out : null
}

/** Garmin RPE (`directWorkoutRpe`) is 10–100 in steps of 10; the app uses 1–10. */
function garminRpe(v: unknown): number | null {
  const n = num(v)
  if (n === null || n <= 0) return null
  const r = n > 10 ? n / 10 : n
  return r >= 1 && r <= 10 ? r : null
}

/**
 * Garmin activity-list summary (+ engine output, + optional FIT summary) → the
 * normalized `Activity` every page reads from intervals_icu_workouts.payload.
 * Pure. Field choices mirror normalizeActivity so a Garmin-only athlete's rows
 * look like an intervals athlete's:
 *   - load / intensity / HR load / power load come from the in-house engine
 *     (`computed`), not Garmin's proprietary Training Load;
 *   - NP is the engine's stream NP when it has one (closer to intervals than
 *     the device `normPower`);
 *   - pace and moving time use Garmin `movingDuration`, like the engine.
 * `opts.parent` is the multisport parent summary: legs inherit its race flag.
 */
export function normalizeGarminActivity(
  summary: Record<string, unknown>,
  computed: Record<string, unknown> | null | undefined,
  fitSummary?: FitSummary | null,
  opts: { parent?: Record<string, unknown> | null; syncedAtIso?: string } = {},
): Activity {
  const c = (computed ?? {}) as ComputedLike
  const typeKey = str(obj(summary.activityType).typeKey)
  const sport = garminSport(typeKey)
  const f = activityLoadFields(summary)
  const fit = fitSummary?.status === 'ok' ? fitSummary : null
  const isRun = sport === 'run'
  const isBike = sport === 'bike'
  const startLocal = str(summary.startTimeLocal)?.replace(' ', 'T') ?? null
  const moving = f.movingSec > 0 ? Math.round(f.movingSec) : null
  const elapsed = round(f.elapsedSec ?? num(summary.duration))
  const speed = pos(summary.averageSpeed)
  const gap = isRun ? pos(summary.avgGradeAdjustedSpeed) : null
  const v = c.variants ?? {}
  const np = isBike ? (v.power?.npW ?? pos(summary.normPower)) : null
  const avgHr = pos(summary.averageHR)
  const rpe = garminRpe(summary.directWorkoutRpe)
  const swim = swimLengths(sport, fit)
  const poolCm = pos(summary.poolLength)
  const unit = str(obj(summary.unitOfPoolLength).unitKey)
  const parentEvent = opts.parent ? obj(opts.parent.eventType).typeKey : null
  const cadence =
    num(summary.averageRunningCadenceInStepsPerMinute) ??
    num(summary.averageBikingCadenceInRevPerMinute) ??
    num(summary.averageSwimCadenceInStrokesPerMinute)
  const powerZones = isBike ? zoneSeconds(summary, 'powerTimeInZone_') : null
  const fitAscent = fit && fit.totalAscentM !== null && summary.parentId == null ? fit : null
  const gain = fitAscent ? fitAscent.totalAscentM : num(summary.elevationGain)

  return {
    externalId: garminExternalId(String(summary.activityId)),
    source: 'garmin',
    sport,
    rawSport: typeKey,
    title: str(summary.activityName) ?? `${sport.charAt(0).toUpperCase()}${sport.slice(1)} workout`,
    description: str(summary.description),
    date: activityLocalDate(summary) ?? '',
    startTime: startLocal,
    durationSec: moving ?? elapsed,
    movingTimeSec: moving,
    elapsedTimeSec: elapsed,
    distanceM: pos(summary.distance),
    elevationGainM: round(gain),
    elevationLossM: round(fitAscent ? fitAscent.totalDescentM : num(summary.elevationLoss)),
    // Both figures are the device's own (barometric), unlike intervals' re-derived gain.
    elevationSource: gain !== null ? 'device' : null,
    elevationGainIntervalsM: null,
    avgHr,
    maxHr: pos(summary.maxHR),
    hrLoad: round(v.hr?.load ?? null),
    avgPower: isBike ? pos(summary.avgPower) : null,
    weightedAvgPower: round(np),
    powerLoad: round(v.power?.load ?? null),
    avgSpeed: speed,
    paceSecondsPerKm: speed ? 1000 / speed : null,
    gradeAdjustedPaceSecondsPerKm: gap ? 1000 / gap : null,
    avgCadence: cadence !== null && cadence > 0 ? cadence : null,
    groundContactMs: isRun ? round(pos(summary.avgGroundContactTime) ?? fit?.runForm?.groundContactMs ?? null) : null,
    groundContactBalancePct: isRun ? round(pos(summary.avgGroundContactBalance) ?? fit?.runForm?.groundContactBalancePct ?? null, 1) : null,
    // Garmin reports oscillation in cm and stride length in cm.
    verticalOscillationMm: isRun
      ? round(pos(summary.avgVerticalOscillation) !== null ? pos(summary.avgVerticalOscillation)! * 10 : (fit?.runForm?.verticalOscillationMm ?? null), 1)
      : null,
    verticalRatioPct: isRun ? round(pos(summary.avgVerticalRatio) ?? fit?.runForm?.verticalRatioPct ?? null, 2) : null,
    stepLengthM: isRun
      ? round(pos(summary.avgStrideLength) !== null ? pos(summary.avgStrideLength)! / 100 : (fit?.runForm?.stepLengthM ?? null), 3)
      : null,
    runPowerW: isRun ? (runPower(fit) ?? round(pos(summary.avgPower))) : null,
    trainingEffectAerobic: round(num(summary.aerobicTrainingEffect) ?? fit?.trainingEffectAerobic ?? null, 1),
    trainingEffectAnaerobic: round(num(summary.anaerobicTrainingEffect) ?? fit?.trainingEffectAnaerobic ?? null, 1),
    primaryBenefit: fit?.primaryBenefit ?? null,
    estSweatLossMl: pos(summary.waterEstimated) ?? fit?.estSweatLossMl ?? null,
    avgRespirationBpm: round(pos(summary.avgRespirationRate) ?? fit?.avgRespirationBpm ?? null, 2),
    avgTempC: fit?.avgTempC ?? null,
    swimStrokesPerLength: swim.swimStrokesPerLength ?? (sport === 'swim' ? round(pos(summary.avgStrokes), 1) : null),
    swimSecPerLength: swim.swimSecPerLength,
    swolf: swim.swolf ?? (sport === 'swim' ? pos(summary.averageSwolf) : null),
    swimPoolLengthM: swim.swimPoolLengthM ?? (poolCm !== null ? (unit === 'meter' || !unit ? poolCm / 100 : null) : null),
    trainingLoad: num(c.load) ?? null,
    intensity: num(c.intensity) ?? null,
    // Fitness comes from the daily series (insights/fitness.ts), not stamped per activity.
    atl: null,
    ctl: null,
    tsb: null,
    ftpAtTime: isBike ? (c.thresholds?.ftpWatts ?? null) : null,
    estimatedFtp: null,
    wPrime: null,
    lthr: c.thresholds?.lthr ?? null,
    decoupling: null,
    efficiencyFactor: np && avgHr ? Math.round((np / avgHr) * 1000) / 1000 : null,
    polarizationIndex: null,
    hrZoneTimesSec: zoneSeconds(summary, 'hrTimeInZone_'),
    powerZoneTimesSec: powerZones ? powerZones.map((secs, i): ZoneTime => ({ id: `Z${i + 1}`, secs })) : null,
    paceZoneTimesSec: null,
    calories: pos(summary.calories),
    perceivedExertion: rpe,
    sessionRpe: rpe !== null && moving ? Math.round((rpe * moving) / 60) : null,
    feel: null,
    isRace: f.isRace || parentEvent === 'race',
    isTrainer: INDOOR.test(typeKey ?? ''),
    device: null,
    sourceApp: 'GARMIN_CONNECT',
    syncedAt: opts.syncedAtIso ?? new Date(0).toISOString(),
  }
}

/**
 * Normalized Garmin day → the intervals `Wellness` shape that Health, the
 * coach, readiness and fitness read from intervals_icu_wellness.payload.
 * Garmin's overnight HRV (lastNightAvg) is an RMSSD, like intervals' `hrv`.
 * Subjective fields and intervals' own ctl/atl don't exist on Garmin.
 */
export function garminDayToWellness(day: GarminDay, syncedAtIso: string): Wellness {
  return {
    date: day.date,
    readiness: null,
    sleepScore: day.sleep?.score ?? null,
    sleepDurationSec: day.sleep?.durationSec ?? null,
    restingHr: day.restingHr,
    hrvRmssd: day.hrv?.lastNightAvg ?? null,
    stress: day.stress?.avg ?? null,
    bodyBattery: day.bodyBattery?.max ?? null,
    spo2: null,
    respiration: day.respiration?.avg ?? day.sleep?.avgRespiration ?? null,
    weightKg: day.weightKg,
    bodyFatPct: null,
    mood: null,
    motivation: null,
    soreness: null,
    fatigue: null,
    steps: day.steps,
    sleepQuality: null,
    hrvSdnn: null,
    vo2max: null,
    kcalConsumed: null,
    ctl: null,
    atl: null,
    rampRate: null,
    notes: null,
    syncedAt: syncedAtIso,
  }
}

/* ───────────────────────── daily wellness ───────────────────────── */

export type GarminDayRaw = {
  summary?: Record<string, unknown> | null
  sleep?: Record<string, unknown> | null
  hrv?: Record<string, unknown> | null
  weight?: Record<string, unknown> | null
}

const pct = (v: unknown) => {
  const n = num(v)
  return n === null ? null : Math.round(n * 1000) / 10
}

export function normalizeGarminDay(date: string, raw: GarminDayRaw): GarminDay {
  const s = obj(raw.summary)
  const hr = obj(s.heartRate)
  const bb = obj(s.bodyBattery)
  const st = obj(s.stress)
  const resp = obj(s.respiration)
  const im = obj(s.intensityMinutes)
  const steps = obj(obj(s.movement).steps)

  const sl = raw.sleep ? obj(raw.sleep) : null
  const sleepSec = sl ? num(sl.sleepTimeSeconds) : null
  const need = sl ? obj(sl.sleepNeed) : {}
  const scores = sl ? obj(obj(sl.sleepScores).overall) : {}

  const h = raw.hrv ? obj(raw.hrv) : null
  const base = h ? obj(h.baseline) : {}

  const w = raw.weight ? obj(raw.weight) : null
  const grams = w ? num(w.weight) ?? num(obj(w.latestWeight).weight) : null

  const hasSummary = Object.keys(s).length > 0
  return {
    date,
    restingHr: num(hr.restingValue),
    minHr: num(hr.minValue),
    maxHr: num(hr.maxValue),
    sleep:
      sl && sleepSec && sleepSec > 0
        ? {
            durationSec: sleepSec,
            deepSec: num(sl.deepSleepSeconds),
            lightSec: num(sl.lightSleepSeconds),
            remSec: num(sl.remSleepSeconds),
            awakeSec: num(sl.awakeSleepSeconds),
            score: num(scores.value),
            scoreQualifier: str(scores.qualifierKey),
            awakeCount: num(sl.awakeCount),
            avgSleepStress: num(sl.avgSleepStress),
            avgRespiration: num(sl.averageRespirationValue),
            avgHr: num(sl.avgHeartRate),
            needMin: num(need.actual),
            needBaselineMin: num(need.baseline),
            needFeedback: str(need.feedback),
          }
        : null,
    hrv:
      h && num(h.lastNightAvg) !== null
        ? {
            lastNightAvg: num(h.lastNightAvg),
            lastNight5MinHigh: num(h.lastNight5MinHigh),
            weeklyAvg: num(h.weeklyAvg),
            status: str(h.status),
            baselineLow: num(base.balancedLow),
            baselineHigh: num(base.balancedUpper),
          }
        : null,
    bodyBattery:
      hasSummary && num(bb.maxValue) !== null
        ? { min: num(bb.minValue), max: num(bb.maxValue), charged: num(bb.chargedValue), drained: num(bb.drainedValue), end: num(bb.latestValue) }
        : null,
    stress:
      hasSummary && num(st.avgLevel) !== null && (num(st.avgLevel) ?? -1) >= 0
        ? {
            avg: num(st.avgLevel),
            max: num(st.maxLevel),
            // 'unknown' while the day is still in progress.
            qualifier: str(st.qualifier)?.toLowerCase() === 'unknown' ? null : str(st.qualifier),
            highPct: pct(st.highStressProportion),
            restPct: pct(st.restProportion),
          }
        : null,
    respiration: hasSummary && num(resp.avgValue) !== null ? { avg: num(resp.avgValue), min: num(resp.minValue), max: num(resp.maxValue) } : null,
    intensityMinutes: hasSummary ? { moderate: num(im.moderate), vigorous: num(im.vigorous) } : null,
    steps: num(steps.value),
    weightKg: grams !== null ? Math.round(grams / 100) / 10 : null,
  }
}
