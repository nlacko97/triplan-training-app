/**
 * Day-vs-baseline bands for the Health daily log (HRV, resting HR, sleep).
 * Pure: used by the server (`health/days.ts`) and the client.
 *
 * Baseline: the 60 days before the day. Two fixes over a plain mean ± SD:
 *   - HRV is compared on a log scale (rMSSD is right-skewed; a 20 % drop
 *     means the same at 50 ms as at 100 ms).
 *   - Nights more than BAND_TRIM_SD robust SDs (median / MAD) from the median
 *     are left out before the mean and SD are taken. One illness night
 *     (26 ms against ~85) otherwise widens the band for two months, and a
 *     real 25 % drop only reads "a bit low".
 *
 * Bands are judged in the metric's good direction (resting HR is flipped):
 *   high  z > +1      well above usual (purple)
 *   good  -1 … +1     usual (green)
 *   low   -2 … -1     below usual (amber): worse than ~5 in 6 normal nights
 *   warn  z < -2      well below usual (red): a real warning sign
 * Checked on two athletes' full history (Dec 2026): amber ~9-16 % of days,
 * red ~2-7 % (sleep score ~10 %: those are Garmin "poor" nights, 52-61),
 * illness nights red.
 */

export type MetricBand = 'high' | 'good' | 'low' | 'warn' | 'unknown'

export const BAND_HIGH_SD = 1
export const BAND_LOW_SD = 1
export const BAND_WARN_SD = 2
/** Baseline nights further than this many robust SDs from the median are dropped. */
export const BAND_TRIM_SD = 3.5
/** Readings needed in the 60-day window before a day gets a band. */
export const BAND_MIN_POINTS = 7

export type BaselineStats = {
  /** Baseline centre in the metric's own unit (geometric mean for log metrics). */
  center: number
  /** SD on the comparison scale (log units for log metrics), floored. */
  sd: number
  /** Readings kept after trimming. */
  n: number
}

const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const n = s.length
  return n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2
}
const sampleSd = (xs: number[]) => {
  if (xs.length < 2) return 0
  const m = mean(xs)
  return Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / (xs.length - 1))
}

/**
 * Trimmed baseline. `sdFloor` is a fraction of the centre (on the log scale it
 * is used as-is: 0.04 log units ≈ 4 %). Returns null below BAND_MIN_POINTS.
 */
export function baselineStats(values: number[], opts: { log?: boolean; sdFloor: number }): BaselineStats | null {
  const raw = values.filter((v) => Number.isFinite(v) && (!opts.log || v > 0))
  if (raw.length < BAND_MIN_POINTS) return null
  const xs = opts.log ? raw.map(Math.log) : raw
  const floorOf = (c: number) => (opts.log ? opts.sdFloor : Math.abs(c) * opts.sdFloor)
  const med = median(xs)
  const robust = Math.max(1.4826 * median(xs.map((x) => Math.abs(x - med))), floorOf(med))
  const kept = xs.filter((x) => Math.abs(x - med) <= BAND_TRIM_SD * robust)
  const use = kept.length >= BAND_MIN_POINTS ? kept : xs
  const m = mean(use)
  return {
    center: opts.log ? Math.exp(m) : m,
    sd: Math.max(sampleSd(use), floorOf(m)),
    n: use.length,
  }
}

/** z of `value` against the baseline, on the baseline's scale. */
export function zAgainst(value: number, b: BaselineStats, log = false): number | null {
  if (!Number.isFinite(value) || (log && value <= 0) || !(b.sd > 0)) return null
  return log ? (Math.log(value) - Math.log(b.center)) / b.sd : (value - b.center) / b.sd
}

/** Band for a z-score; `lowerIsBetter` flips it (resting HR). */
export function bandOf(z: number | null, lowerIsBetter = false): MetricBand {
  if (z === null || !Number.isFinite(z)) return 'unknown'
  const g = lowerIsBetter ? -z : z
  if (g > BAND_HIGH_SD) return 'high'
  if (g < -BAND_WARN_SD) return 'warn'
  if (g < -BAND_LOW_SD) return 'low'
  return 'good'
}

export const BAND_LABEL: Record<MetricBand, string> = {
  high: 'Well above usual',
  good: 'Usual',
  low: 'Below usual',
  warn: 'Well below usual',
  unknown: 'No baseline yet',
}
