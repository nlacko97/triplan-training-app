/**
 * Training load engine. Reproduces intervals.icu's three load models so an
 * athlete without intervals.icu (Garmin-only) gets the same numbers:
 *
 *   power  TSS   = moving h × (NP / FTP)² × 100
 *   pace   load  = moving h × (GAP / threshold speed)² × 100   (swim: speed / CSS)
 *   hr     HRSS  = Banister TRIMP ÷ TRIMP of 60 min at LTHR × 100
 *
 * Verified against intervals' stored values on Laszlo's history: power and run
 * pace within ±1%, HRSS = TRIMP × 100 / TRIMP₆₀(LTHR). The load that counts is
 * picked per sport by preference (intervals defaults: power → hr for rides,
 * pace → hr for runs, hr → pace for swims), see `DEFAULT_LOAD_PREFERENCE`.
 *
 * Pure: no IO. Callers resolve thresholds for the activity date and pass
 * streams parsed from the FIT file (server/services/garmin/streams.ts).
 */

export const LOAD_ENGINE_VERSION = 4

export type LoadSport = 'bike' | 'run' | 'swim' | 'other'
export type LoadType = 'power' | 'pace' | 'hr' | 'estimate'

/** 1 Hz-ish activity samples. `time` is seconds from start; gaps = timer paused. */
export type LoadStreams = {
  time: number[]
  hr?: Array<number | null>
  power?: Array<number | null>
  /**
   * false = stopped (rest at the pool wall, standing at a light). HR load only
   * counts moving samples, matching intervals' moving-time basis; omit when
   * unknown (strength, trainer without speed) and every sample counts.
   */
  moving?: boolean[]
}

export type LoadThresholds = {
  ftpWatts?: number | null
  /** Run threshold pace, s/km. */
  runThresholdSecPerKm?: number | null
  /** Swim CSS, s/100 m. */
  swimCssSecPer100m?: number | null
  lthr?: number | null
  restingHr?: number | null
  maxHr?: number | null
  sex?: 'male' | 'female' | null
}

export type LoadInput = {
  sport: LoadSport
  movingSec: number
  distanceM?: number | null
  /** Device normalized power (Garmin `normPower`); used when the streams have no power. */
  normalizedPowerW?: number | null
  /** Grade-adjusted speed, m/s (Garmin `avgGradeAdjustedSpeed`); runs only. */
  gradeAdjustedSpeedMs?: number | null
  avgSpeedMs?: number | null
  streams?: LoadStreams | null
  thresholds: LoadThresholds
  preference?: LoadType[]
}

export type LoadVariants = {
  power?: { npW: number; intensity: number; load: number }
  pace?: { speedMs: number; thresholdSpeedMs: number; intensity: number; load: number }
  hr?: { trimp: number; trimpPerHourAtLthr: number; load: number }
  estimate?: { load: number }
}

export type ComputedLoad = {
  version: number
  load: number | null
  loadType: LoadType | null
  /** Intensity of the chosen model (IF for power/pace, null for hr/estimate). */
  intensity: number | null
  variants: LoadVariants
  thresholds: LoadThresholds
}

export const DEFAULT_LOAD_PREFERENCE: Record<LoadSport, LoadType[]> = {
  bike: ['power', 'hr', 'estimate'],
  run: ['pace', 'hr', 'power', 'estimate'],
  // intervals' default for pool swims is HR; swim pace load is kept as a variant.
  swim: ['hr', 'pace', 'estimate'],
  other: ['hr', 'estimate'],
}

/** Load per hour for sessions with no HR, power or pace (≈ IF 0.6). */
export const ESTIMATE_LOAD_PER_HOUR = 36

/** Samples further apart than this are a paused timer, not effort. */
const MAX_SAMPLE_GAP_SEC = 10
const NP_WINDOW_SEC = 30

const valid = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)

/** Banister constants. Unknown sex uses the male curve, as intervals does. */
function trimpCurve(sex: LoadThresholds['sex']) {
  return sex === 'female' ? { a: 0.86, b: 1.67 } : { a: 0.64, b: 1.92 }
}

function heartRateReserve(hr: number, restingHr: number, maxHr: number): number {
  const r = (hr - restingHr) / (maxHr - restingHr)
  return Math.min(1, Math.max(0, r))
}

/** Banister TRIMP over the HR stream (minutes × HRr × a·e^(b·HRr)). */
export function trimp(streams: LoadStreams, t: Pick<LoadThresholds, 'restingHr' | 'maxHr' | 'sex'>): number | null {
  const hr = streams.hr
  if (!hr || !valid(t.restingHr) || !valid(t.maxHr) || t.maxHr <= t.restingHr) return null
  const { a, b } = trimpCurve(t.sex)
  let total = 0
  let samples = 0
  for (let i = 1; i < streams.time.length; i++) {
    const dt = streams.time[i]! - streams.time[i - 1]!
    const h = hr[i]
    if (!(dt > 0) || dt > MAX_SAMPLE_GAP_SEC || !valid(h) || h <= 0) continue
    if (streams.moving && streams.moving[i] === false) continue
    const r = heartRateReserve(h, t.restingHr, t.maxHr)
    total += (dt / 60) * r * a * Math.exp(b * r)
    samples++
  }
  return samples ? total : null
}

/** TRIMP accumulated in one hour held exactly at LTHR (HRSS denominator). */
export function trimpPerHourAtLthr(t: Pick<LoadThresholds, 'lthr' | 'restingHr' | 'maxHr' | 'sex'>): number | null {
  if (!valid(t.lthr) || !valid(t.restingHr) || !valid(t.maxHr) || t.maxHr <= t.restingHr) return null
  const { a, b } = trimpCurve(t.sex)
  const r = heartRateReserve(t.lthr, t.restingHr, t.maxHr)
  return 60 * r * a * Math.exp(b * r)
}

/**
 * Normalized power: 30 s rolling mean → 4th power mean → 4th root. Gaps longer
 * than MAX_SAMPLE_GAP_SEC restart the window (paused timer).
 */
export function normalizedPower(streams: LoadStreams): number | null {
  const p = streams.power
  if (!p) return null
  const rolling: number[] = []
  let window: Array<{ t: number; w: number }> = []
  let sum = 0
  for (let i = 0; i < streams.time.length; i++) {
    const t = streams.time[i]!
    if (window.length && t - window[window.length - 1]!.t > MAX_SAMPLE_GAP_SEC) {
      window = []
      sum = 0
    }
    const w = valid(p[i]) ? Math.max(0, p[i] as number) : 0
    window.push({ t, w })
    sum += w
    while (window.length && t - window[0]!.t >= NP_WINDOW_SEC) sum -= window.shift()!.w
    if (window.length && t - window[0]!.t >= NP_WINDOW_SEC - 1) rolling.push(sum / window.length)
  }
  if (!rolling.length) return null
  const mean4 = rolling.reduce((s, v) => s + v ** 4, 0) / rolling.length
  return mean4 ** 0.25
}

/** Moving hours × IF² × 100 — the shared TSS shape for power and pace. */
const tssShape = (movingSec: number, intensity: number) => (movingSec / 3600) * intensity ** 2 * 100

export function computeLoad(input: LoadInput): ComputedLoad {
  const { sport, movingSec, thresholds: th } = input
  const variants: LoadVariants = {}
  const moving = valid(movingSec) && movingSec > 0 ? movingSec : 0

  // Power (rides; runs only when a run-power FTP is ever modelled — not yet).
  if (sport === 'bike' && valid(th.ftpWatts) && th.ftpWatts > 0 && moving > 0) {
    // Stream NP first: it tracks intervals within ~1 W, Garmin's own NP runs ~4 W high.
    const streamNp = input.streams?.power ? normalizedPower(input.streams) : null
    const np = valid(streamNp) && streamNp > 0
      ? streamNp
      : valid(input.normalizedPowerW) && input.normalizedPowerW > 0 ? input.normalizedPowerW : null
    if (valid(np) && np > 0) {
      const intensity = np / th.ftpWatts
      variants.power = { npW: np, intensity, load: tssShape(moving, intensity) }
    }
  }

  // Pace: runs use grade-adjusted speed vs threshold pace, swims speed vs CSS.
  if (moving > 0) {
    let speed: number | null = null
    let threshold: number | null = null
    if (sport === 'run' && valid(th.runThresholdSecPerKm) && th.runThresholdSecPerKm > 0) {
      speed = valid(input.gradeAdjustedSpeedMs) && input.gradeAdjustedSpeedMs > 0
        ? input.gradeAdjustedSpeedMs
        : valid(input.avgSpeedMs) && input.avgSpeedMs > 0 ? input.avgSpeedMs : null
      threshold = 1000 / th.runThresholdSecPerKm
    } else if (sport === 'swim' && valid(th.swimCssSecPer100m) && th.swimCssSecPer100m > 0) {
      speed = valid(input.distanceM) && input.distanceM > 0 ? input.distanceM / moving : null
      threshold = 100 / th.swimCssSecPer100m
    }
    if (speed !== null && threshold !== null) {
      const intensity = speed / threshold
      variants.pace = { speedMs: speed, thresholdSpeedMs: threshold, intensity, load: tssShape(moving, intensity) }
    }
  }

  // Heart rate.
  if (input.streams) {
    const tr = trimp(input.streams, th)
    const perHour = trimpPerHourAtLthr(th)
    if (tr !== null && perHour !== null && perHour > 0) {
      variants.hr = { trimp: tr, trimpPerHourAtLthr: perHour, load: (tr / perHour) * 100 }
    }
  }

  if (moving > 0) variants.estimate = { load: (moving / 3600) * ESTIMATE_LOAD_PER_HOUR }

  const preference = input.preference ?? DEFAULT_LOAD_PREFERENCE[sport]
  const chosen = preference.find((type) => variants[type] !== undefined) ?? null
  const v = chosen ? variants[chosen] : undefined
  const intensity = chosen === 'power' ? variants.power!.intensity : chosen === 'pace' ? variants.pace!.intensity : null
  return {
    version: LOAD_ENGINE_VERSION,
    load: v ? Math.round(v.load) : null,
    loadType: chosen,
    intensity: intensity === null ? null : Math.round(intensity * 1000) / 1000,
    variants,
    thresholds: th,
  }
}
