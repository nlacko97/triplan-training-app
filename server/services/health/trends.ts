/**
 * Per-metric trend panels.
 *
 * Method (per metric, per window of N = 7 / 30 / 90 / 365 days ending today):
 *   - mean / prevMean: mean of the window vs the N days before it (>= 3 readings each);
 *     delta = mean - prevMean (absolute and %).
 *   - rolling line: 7-day trailing mean (>= 3 readings in the 7 days).
 *   - direction: for N >= 30 a Mann-Kendall test on the window's readings
 *     (|Z| >= 1.96, ~95% confidence, needs >= 8 readings) decides if there is a
 *     monotonic trend; its sign follows the OLS slope. For N = 7 (too short for
 *     Mann-Kendall) the delta must exceed 0.75 SD of the preceding 60 days.
 *     Anything else is "flat" - no claim of a trend.
 *   - baseline band: 7d/30d windows use mean +/- 0.75 SD of the 60 days *before*
 *     the window (so a bad week can't redefine normal); 90d/365d use the window itself.
 *   - personal range p10-p90 of the window; best / worst day by the metric's polarity.
 */
import type { HealthDay, MetricTrend, TrendMetricKey, TrendPoint, TrendWindow } from '../../../shared/health'
import { mannKendallZ, mean, nums, percentile, round, sd, slope } from './stats'

type Spec = {
  key: TrendMetricKey
  label: string
  unit: string
  decimals: number
  lowerIsBetter: boolean
  /** Direction has no good/bad reading (e.g. ATL). */
  neutral?: boolean
  get: (d: HealthDay) => number | null
}

export const TREND_SPECS: Spec[] = [
  { key: 'hrv', label: 'HRV', unit: 'ms', decimals: 0, lowerIsBetter: false, get: (d) => d.hrv },
  { key: 'rhr', label: 'Resting HR', unit: 'bpm', decimals: 1, lowerIsBetter: true, get: (d) => d.rhr },
  { key: 'sleepSec', label: 'Sleep duration', unit: 'h', decimals: 1, lowerIsBetter: false, get: (d) => (d.sleepSec === null ? null : d.sleepSec / 3600) },
  { key: 'sleepScore', label: 'Sleep score', unit: '', decimals: 0, lowerIsBetter: false, get: (d) => d.sleepScore },
  { key: 'weightKg', label: 'Weight', unit: 'kg', decimals: 1, lowerIsBetter: true, neutral: true, get: (d) => d.weightKg },
  { key: 'vo2max', label: 'VO2max', unit: '', decimals: 1, lowerIsBetter: false, get: (d) => d.vo2max },
  { key: 'ctl', label: 'Fitness (CTL)', unit: '', decimals: 0, lowerIsBetter: false, get: (d) => d.ctl },
  { key: 'atl', label: 'Fatigue (ATL)', unit: '', decimals: 0, lowerIsBetter: true, neutral: true, get: (d) => d.atl },
]

export const TREND_WINDOWS = [7, 30, 90, 365] as const
const BAND_SD = 0.75

function windowStats(
  series: Array<{ date: string; v: number | null }>,
  N: (typeof TREND_WINDOWS)[number],
  spec: Spec,
): TrendWindow {
  const L = series.length
  const cur = series.slice(Math.max(0, L - N))
  const prev = series.slice(Math.max(0, L - 2 * N), Math.max(0, L - N))
  const base60 = series.slice(Math.max(0, L - N - 60), Math.max(0, L - N))
  const curVals = nums(cur.map((p) => p.v))
  const prevVals = nums(prev.map((p) => p.v))
  const m = curVals.length >= 3 ? mean(curVals) : null
  const pm = prevVals.length >= 3 ? mean(prevVals) : null
  const deltaAbs = m !== null && pm !== null ? m - pm : null
  const deltaPct = deltaAbs !== null && pm ? (deltaAbs / Math.abs(pm)) * 100 : null

  // Trend.
  let slopePerDay: number | null = null
  let mkZ: number | null = null
  let direction: TrendWindow['direction'] = 'flat'
  let significant = false
  const idx: number[] = []
  const ys: number[] = []
  cur.forEach((p, i) => {
    if (p.v !== null) {
      idx.push(i)
      ys.push(p.v)
    }
  })
  if (ys.length >= 3) slopePerDay = slope(idx, ys)
  if (N >= 30) {
    mkZ = mannKendallZ(ys)
    if (mkZ !== null && Math.abs(mkZ) >= 1.96 && slopePerDay !== null && slopePerDay !== 0) {
      significant = true
      direction = slopePerDay > 0 ? 'up' : 'down'
    }
  } else if (deltaAbs !== null) {
    const bsd = sd(nums(base60.map((p) => p.v)))
    if (bsd && Math.abs(deltaAbs) > BAND_SD * bsd) {
      significant = true
      direction = deltaAbs > 0 ? 'up' : 'down'
    }
  }

  // Band.
  const bandSrc = N <= 30 ? nums(base60.map((p) => p.v)) : curVals
  const bm = bandSrc.length >= 7 ? mean(bandSrc) : null
  const bs = bandSrc.length >= 7 ? sd(bandSrc) : null

  // Rolling 7-day trailing mean over the full series, sliced to the window.
  const startIdx = Math.max(0, L - N)
  const points: TrendPoint[] = cur.map((p, i) => {
    const gi = startIdx + i
    const win = nums(series.slice(Math.max(0, gi - 6), gi + 1).map((x) => x.v))
    return { date: p.date, value: p.v, rolling: win.length >= 3 ? round(mean(win)!, 3) : null }
  })

  // Best / worst.
  let best: TrendWindow['best'] = null
  let worst: TrendWindow['worst'] = null
  if (!spec.neutral) {
    for (const p of cur) {
      if (p.v === null) continue
      const better = (a: number, b: number) => (spec.lowerIsBetter ? a < b : a > b)
      if (!best || better(p.v, best.value)) best = { date: p.date, value: p.v }
      if (!worst || better(worst.value, p.v)) worst = { date: p.date, value: p.v }
    }
  }

  return {
    days: N,
    n: curVals.length,
    mean: m,
    prevMean: pm,
    deltaAbs,
    deltaPct,
    slopePerDay,
    mkZ: mkZ === null ? null : round(mkZ, 2),
    direction,
    significant,
    favourable: direction === 'flat' || spec.neutral ? null : (direction === 'down') === spec.lowerIsBetter,
    p10: curVals.length >= 5 ? percentile(curVals, 0.1) : null,
    p90: curVals.length >= 5 ? percentile(curVals, 0.9) : null,
    bandLow: bm !== null && bs !== null ? bm - BAND_SD * bs : null,
    bandHigh: bm !== null && bs !== null ? bm + BAND_SD * bs : null,
    best,
    worst,
    points,
  }
}

/** `days` must be oldest-first and contiguous (as produced by buildDayRecords). */
export function computeTrends(days: HealthDay[]): MetricTrend[] {
  const out: MetricTrend[] = []
  for (const spec of TREND_SPECS) {
    const series = days.map((d) => ({ date: d.date, v: spec.get(d) }))
    const lastIdx = (() => {
      for (let i = series.length - 1; i >= 0; i--) if (series[i]!.v !== null) return i
      return -1
    })()
    // Skip metrics never recorded in the last year.
    if (nums(series.slice(-365).map((p) => p.v)).length < 3) continue
    out.push({
      key: spec.key,
      label: spec.label,
      unit: spec.unit,
      decimals: spec.decimals,
      lowerIsBetter: spec.lowerIsBetter,
      latest: lastIdx >= 0 ? { date: series[lastIdx]!.date, value: series[lastIdx]!.v! } : null,
      windows: TREND_WINDOWS.map((N) => windowStats(series, N, spec)),
    })
  }
  return out
}
