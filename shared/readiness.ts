/**
 * Readiness model shared by the client (Home, Health) and the server (insights
 * builder). Pure functions only — no Vue / Nitro imports — so both sides
 * compute the same number from the same constants.
 *
 * Model (HRV4Training-style):
 *   - HRV: the 7-day rolling mean is compared against a 60-day baseline taken
 *     from the days *before* the rolling window. The baseline's normal range is
 *     mean ± NORMAL_BAND_SD × SD. Because the rolling window is excluded from
 *     the baseline, a week of suppressed HRV can't quietly become the new
 *     normal and read "Good to go" again.
 *   - The latest day's reading is blended in (acute signal) so a single bad
 *     night still moves the score, but the trend dominates.
 *   - Resting HR: same treatment, inverted (lower is better).
 *   - Sleep: absolute — sleep score when present, else duration vs 7.5 h.
 *
 * Calibration (unchanged from the previous model so labels keep their meaning):
 *   - All metrics on baseline → ~65 ("Good to go")
 *   - +1 SD HRV / -1 SD RHR / good sleep → ~85
 *   - -1 SD HRV / +1 SD RHR / poor sleep → ~45
 */

export const READINESS_ROLLING_DAYS = 7
export const READINESS_BASELINE_DAYS = 60
/** Minimum readings in the baseline window before a metric is scored. */
export const READINESS_MIN_BASELINE_POINTS = 7
/** Normal range = baseline mean ± this many SDs (HRV4Training uses ~0.5–1). */
export const READINESS_NORMAL_BAND_SD = 0.75
/** Share of the metric z-score coming from the 7-day rolling mean (rest = latest day). */
export const READINESS_TREND_WEIGHT = 0.6
export const READINESS_WEIGHTS = { hrv: 0.4, restingHr: 0.3, sleep: 0.3 } as const
export const READINESS_SLEEP_TARGET_SEC = 7.5 * 3600
/** Score points per SD of deviation from baseline (65 at baseline). */
const NEUTRAL_SUBSCORE = 0.65
const SUBSCORE_PER_SD = 0.2
/** SD floors as a fraction of the baseline mean — stops a very stable baseline
 *  from turning a trivial wobble into a ±3 SD event. */
const SD_FLOOR_FRACTION = { hrv: 0.04, restingHr: 0.02 } as const
/** Days of history needed to score every day in a window of `n` days. */
export const READINESS_HISTORY_DAYS = READINESS_BASELINE_DAYS + READINESS_ROLLING_DAYS

export type ReadinessInput = {
  /** YYYY-MM-DD. Optional for backward compatibility — when absent, entries
   *  are treated as consecutive days. */
  date?: string
  hrvRmssd: number | null
  restingHr: number | null
  sleepScore: number | null
  sleepDurationSec: number | null
  /** Upstream (intervals.icu) score, used verbatim when present. */
  readiness?: number | null
}

export type MetricStatus = 'below' | 'normal' | 'above' | 'unknown'

export type MetricComponent = {
  /** Latest-day reading (the as-of day). */
  latest: number | null
  /** Mean of the 7-day rolling window. */
  rollingMean: number | null
  baselineMean: number | null
  baselineSd: number | null
  /** Normal range: baselineMean ± NORMAL_BAND_SD × SD. */
  normalLow: number | null
  normalHigh: number | null
  /** (rollingMean − baselineMean) / SD. */
  rollingZ: number | null
  /** (latest − baselineMean) / SD. */
  latestZ: number | null
  /** Rolling mean vs baseline, in %. */
  deltaPct: number | null
  /** Where the rolling mean sits relative to the normal range. */
  status: MetricStatus
  /** 0..1 contribution before weighting; null when the metric isn't scored. */
  subscore: number | null
  baselinePoints: number
}

export type SleepComponent = {
  sleepScore: number | null
  sleepDurationSec: number | null
  subscore: number | null
}

export type ReadinessDetail = {
  score: number | null
  /** Date of the wellness entry the score describes. */
  asOfDate: string | null
  /** True when asOfDate is before `today` (today's wellness hasn't synced). */
  isStale: boolean
  /** Whole days between asOfDate and today (0 when fresh). */
  daysStale: number
  source: 'intervals.icu' | 'computed' | 'none'
  components: {
    hrv: MetricComponent
    restingHr: MetricComponent
    sleep: SleepComponent
  }
}

const MS_PER_DAY = 86_400_000

function dayNumber(iso: string): number {
  return Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / MS_PER_DAY)
}

/** Local-time YYYY-MM-DD (matches useFormat.todayIso on the client). */
export function localTodayIso(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length
const sdOf = (xs: number[], m: number) => Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / xs.length)
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

function hasSignal(e: ReadinessInput): boolean {
  return (
    isNum(e.hrvRmssd) ||
    isNum(e.restingHr) ||
    isNum(e.sleepScore) ||
    isNum(e.sleepDurationSec) ||
    isNum(e.readiness)
  )
}

function emptyMetric(): MetricComponent {
  return {
    latest: null,
    rollingMean: null,
    baselineMean: null,
    baselineSd: null,
    normalLow: null,
    normalHigh: null,
    rollingZ: null,
    latestZ: null,
    deltaPct: null,
    status: 'unknown',
    subscore: null,
    baselinePoints: 0,
  }
}

type Located = { offset: number; entry: ReadinessInput }

function scoreMetric(
  located: Located[],
  key: 'hrvRmssd' | 'restingHr',
  higherIsBetter: boolean,
  sdFloorFraction: number,
): MetricComponent {
  const out = emptyMetric()
  // offset = days before the as-of day (0 = as-of day).
  const anchor = located.find((l) => l.offset === 0)?.entry
  const latest = anchor && isNum(anchor[key]) ? (anchor[key] as number) : null
  const rolling: number[] = []
  const baseline: number[] = []
  for (const { offset, entry } of located) {
    const v = entry[key]
    if (!isNum(v)) continue
    if (offset < READINESS_ROLLING_DAYS) rolling.push(v)
    else if (offset < READINESS_ROLLING_DAYS + READINESS_BASELINE_DAYS) baseline.push(v)
  }
  out.latest = latest
  out.rollingMean = rolling.length ? mean(rolling) : null
  out.baselinePoints = baseline.length
  if (baseline.length < READINESS_MIN_BASELINE_POINTS) return out

  const bMean = mean(baseline)
  const bSd = Math.max(sdOf(baseline, bMean), Math.abs(bMean) * sdFloorFraction, 1e-6)
  out.baselineMean = bMean
  out.baselineSd = bSd
  out.normalLow = bMean - READINESS_NORMAL_BAND_SD * bSd
  out.normalHigh = bMean + READINESS_NORMAL_BAND_SD * bSd
  if (out.rollingMean === null) return out

  out.rollingZ = (out.rollingMean - bMean) / bSd
  out.latestZ = latest !== null ? (latest - bMean) / bSd : null
  out.deltaPct = bMean !== 0 ? ((out.rollingMean - bMean) / bMean) * 100 : null
  if (out.rollingMean < out.normalLow) out.status = 'below'
  else if (out.rollingMean > out.normalHigh) out.status = 'above'
  else out.status = 'normal'

  const z =
    out.latestZ !== null
      ? READINESS_TREND_WEIGHT * out.rollingZ + (1 - READINESS_TREND_WEIGHT) * out.latestZ
      : out.rollingZ
  const signed = higherIsBetter ? z : -z
  out.subscore = clamp01(NEUTRAL_SUBSCORE + signed * SUBSCORE_PER_SD)
  return out
}

/**
 * Full readiness read for the most recent wellness entry that carries any
 * signal. `today` (YYYY-MM-DD) drives the staleness flag; defaults to the
 * local date.
 */
export function computeReadinessDetail(
  all: ReadinessInput[],
  opts: { today?: string } = {},
): ReadinessDetail {
  const today = opts.today ?? localTodayIso()
  const empty: ReadinessDetail = {
    score: null,
    asOfDate: null,
    isStale: false,
    daysStale: 0,
    source: 'none',
    components: {
      hrv: emptyMetric(),
      restingHr: emptyMetric(),
      sleep: { sleepScore: null, sleepDurationSec: null, subscore: null },
    },
  }

  const datedAll = all.every((e) => typeof e.date === 'string' && e.date.length >= 10)
  const ordered = datedAll
    ? [...all].sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : 0))
    : all
  let anchorIdx = -1
  for (let i = ordered.length - 1; i >= 0; i--) {
    if (hasSignal(ordered[i]!)) {
      anchorIdx = i
      break
    }
  }
  if (anchorIdx < 0) return empty
  const anchor = ordered[anchorIdx]!

  const located: Located[] = []
  for (let i = 0; i <= anchorIdx; i++) {
    const e = ordered[i]!
    const offset = datedAll ? dayNumber(anchor.date!) - dayNumber(e.date!) : anchorIdx - i
    if (offset < 0 || offset >= READINESS_HISTORY_DAYS) continue
    located.push({ offset, entry: e })
  }

  const hrv = scoreMetric(located, 'hrvRmssd', true, SD_FLOOR_FRACTION.hrv)
  const restingHr = scoreMetric(located, 'restingHr', false, SD_FLOOR_FRACTION.restingHr)

  const sleep: SleepComponent = {
    sleepScore: isNum(anchor.sleepScore) ? anchor.sleepScore : null,
    sleepDurationSec: isNum(anchor.sleepDurationSec) ? anchor.sleepDurationSec : null,
    subscore: null,
  }
  if (sleep.sleepScore !== null) sleep.subscore = clamp01(sleep.sleepScore / 100)
  else if (sleep.sleepDurationSec !== null)
    sleep.subscore = clamp01(sleep.sleepDurationSec / READINESS_SLEEP_TARGET_SEC)

  const asOfDate = datedAll ? anchor.date!.slice(0, 10) : null
  const daysStale = asOfDate ? Math.max(0, dayNumber(today) - dayNumber(asOfDate)) : 0

  let score: number | null = null
  let source: ReadinessDetail['source'] = 'none'
  if (isNum(anchor.readiness)) {
    score = Math.round(anchor.readiness)
    source = 'intervals.icu'
  } else {
    let total = 0
    let weight = 0
    if (hrv.subscore !== null) {
      total += hrv.subscore * READINESS_WEIGHTS.hrv
      weight += READINESS_WEIGHTS.hrv
    }
    if (restingHr.subscore !== null) {
      total += restingHr.subscore * READINESS_WEIGHTS.restingHr
      weight += READINESS_WEIGHTS.restingHr
    }
    if (sleep.subscore !== null) {
      total += sleep.subscore * READINESS_WEIGHTS.sleep
      weight += READINESS_WEIGHTS.sleep
    }
    if (weight >= 0.25) {
      score = Math.round((total / weight) * 100)
      source = 'computed'
    }
  }

  return {
    score,
    asOfDate,
    isStale: daysStale > 0,
    daysStale,
    source,
    components: { hrv, restingHr, sleep },
  }
}

/**
 * Backward-compatible scalar: the readiness score for the latest entry, or
 * null. Ignores staleness — use computeReadinessDetail when you need it.
 */
export function computeReadiness(all: ReadinessInput[]): number | null {
  return computeReadinessDetail(all).score
}

/**
 * Readiness for each of the last `days` entries, each computed from the
 * history up to and including that entry. Entries must be oldest → newest.
 */
export function readinessHistory<T extends ReadinessInput>(
  all: T[],
  days: number,
): Array<{ entry: T; score: number | null }> {
  const start = Math.max(0, all.length - days)
  return all.slice(start).map((entry, k) => ({
    entry,
    score: computeReadinessDetail(all.slice(0, start + k + 1)).score,
  }))
}

export type ReadinessToken = 'positive' | 'warn' | 'danger' | 'ink' | 'mute'

export type ReadinessState = {
  label: string
  /** UiChipLabel tone. */
  tone: 'positive' | 'ink' | 'warn' | 'mute'
  /**
   * Fixed light-theme hex. Kept for back-compat only — it does not follow the
   * dark theme. Prefer `token` / `color`.
   */
  hex: string
  /** Design-token name (see assets/css/main.css) — use as `var(--${token})`. */
  token: ReadinessToken
  /** Ready-to-use theme-aware CSS colour, i.e. `var(--${token})`. */
  color: string
  /** One-line directive for the athlete. */
  advice: string
  /** Same tone, lightened to stay ≥ 4.5:1 on the fixed-dark hero bands (#141414). */
  onDark: string
}

// Dark-theme values of each token; 5.8–7.5:1 on #141414 (the light-theme hexes
// above drop to 2.8:1 for green there).
const ON_DARK: Record<ReadinessToken, string> = {
  mute: '#A39F95',
  positive: '#58B278',
  ink: '#F6F4EE',
  warn: '#E89238',
  danger: '#FF5442',
}

export function readinessState(score: number | null): ReadinessState {
  const s = (
    label: string,
    tone: ReadinessState['tone'],
    hex: string,
    token: ReadinessToken,
    advice: string,
  ): ReadinessState => ({ label, tone, hex, token, color: `var(--${token})`, advice, onDark: ON_DARK[token] })
  if (score === null) return s('No signal', 'mute', '#9B988F', 'mute', 'Sync wellness to read your recovery.')
  if (score >= 80)
    return s('Fully recovered', 'positive', '#1F6A3D', 'positive', 'Green light — a good day to hit quality work hard.')
  if (score >= 65)
    return s('Good to go', 'positive', '#1F6A3D', 'positive', 'Recovered and ready — execute the plan as written.')
  if (score >= 50)
    return s('Moderate', 'ink', '#0A0A0A', 'ink', 'Slightly under par — proceed, but keep easy days easy.')
  if (score >= 40)
    return s('Fatigued', 'warn', '#B85C00', 'warn', 'Recovery is lagging — soften intensity and protect sleep.')
  return s('Run down', 'warn', '#FF3D2E', 'danger', 'Strong fatigue signal — favour rest or easy aerobic only.')
}
