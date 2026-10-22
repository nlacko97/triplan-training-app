/**
 * Pure threshold math — no I/O. Everything here is unit-tested
 * (tests/unit/thresholds.test.ts).
 *
 * Caveat that applies to every estimate: athletes rarely give a true maximal
 * effort in training, so each number is a LOWER BOUND on fitness (FTP/CS too
 * low, CSS/pace-per-km too slow). Callers surface this via `lowerBound`.
 */

export type Confidence = 'high' | 'medium' | 'low'
export type ThresholdMetric = 'ftp' | 'css' | 'run_threshold_pace' | 'lthr'

/** Minimum |delta| before a change is worth proposing. */
export const PROPOSE_MIN_DELTA: Record<ThresholdMetric, { abs?: number; rel?: number }> = {
  ftp: { rel: 0.03 },
  css: { abs: 3 }, // sec/100m
  run_threshold_pace: { abs: 5 }, // sec/km
  lthr: { abs: 3 }, // bpm
}

export function materialDelta(metric: ThresholdMetric, current: number | null, proposed: number): boolean {
  if (current === null || !Number.isFinite(current)) return true
  const rule = PROPOSE_MIN_DELTA[metric]
  const d = Math.abs(proposed - current)
  if (rule.rel !== undefined) return d >= current * rule.rel
  return d >= (rule.abs ?? 0)
}

/** True when `proposed` means a worse fitness than `current` (lower FTP/LTHR, slower pace/CSS). */
export function isWorseDirection(metric: ThresholdMetric, current: number | null, proposed: number): boolean {
  if (current === null) return false
  return metric === 'ftp' || metric === 'lthr' ? proposed < current : proposed > current
}

export type DistanceTime = { distanceM: number; timeSec: number }

export type CriticalSpeedFit = {
  /** metres per second */
  csMps: number
  /** sec per km */
  csPaceSecPerKm: number
  /** anaerobic distance capacity, metres */
  dPrimeM: number
}

/**
 * Two-parameter critical speed model: distance = CS·t + D'. Two maximal
 * efforts of different duration give CS = Δd/Δt and D' = d1 − CS·t1.
 * Returns null for degenerate input or a physically impossible fit
 * (D' < 0 means the longer effort was *faster* per metre than the shorter).
 */
export function fitCriticalSpeed(a: DistanceTime, b: DistanceTime): CriticalSpeedFit | null {
  const [short, long] = a.timeSec <= b.timeSec ? [a, b] : [b, a]
  const dt = long.timeSec - short.timeSec
  const dd = long.distanceM - short.distanceM
  if (!(dt > 0) || !(dd > 0)) return null
  const cs = dd / dt
  const dPrime = short.distanceM - cs * short.timeSec
  if (!(cs > 0) || dPrime < 0) return null
  return { csMps: cs, csPaceSecPerKm: 1000 / cs, dPrimeM: dPrime }
}

/**
 * Pick the effort whose duration is closest to `targetSec` inside
 * [minSec, maxSec] from a best-effort distance/time curve.
 */
export function pickEffort(
  distanceM: number[],
  timeSec: number[],
  targetSec: number,
  minSec: number,
  maxSec: number,
): { index: number; distanceM: number; timeSec: number } | null {
  let best = -1
  let bestGap = Infinity
  for (let i = 0; i < distanceM.length; i++) {
    const t = timeSec[i]!
    const d = distanceM[i]!
    if (!Number.isFinite(t) || !Number.isFinite(d) || t < minSec || t > maxSec) continue
    const gap = Math.abs(t - targetSec)
    if (gap < bestGap) {
      bestGap = gap
      best = i
    }
  }
  if (best < 0) return null
  return { index: best, distanceM: distanceM[best]!, timeSec: timeSec[best]! }
}

/**
 * Swim CSS in sec/100m from a 200 m and a 400 m time: speed = 200 / (t400 − t200).
 * Plausibility: t400 must exceed 2·t200 (you slow down) but by at most 32 s —
 * i.e. CSS is within 8 s/100m of 400 m pace. Anything outside means the splits
 * were not comparable efforts (rest included, drill sets, lap-count errors).
 */
export function cssFromPair(t200: number, t400: number): number | null {
  if (!(t200 > 0) || !(t400 > t200)) return null
  if (t400 <= 2 * t200 || t400 > 2 * t200 + 32) return null
  return (t400 - t200) / 2
}

export type FtpFromCurve = {
  value: number
  basis: '20min' | '8min'
  watts20: number | null
  watts8: number | null
}

/** FTP = max(best 20 min × 0.95, best 8 min × 0.90). */
export function ftpFromCurve(w20: number | null, w8: number | null): FtpFromCurve | null {
  const a = w20 && w20 > 0 ? w20 * 0.95 : null
  const b = w8 && w8 > 0 ? w8 * 0.9 : null
  if (a === null && b === null) return null
  if (b === null || (a !== null && a >= b)) return { value: a!, basis: '20min', watts20: w20, watts8: w8 }
  return { value: b, basis: '8min', watts20: w20, watts8: w8 }
}

export function median(values: number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((x, y) => x - y)
  if (!v.length) return null
  const mid = Math.floor(v.length / 2)
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2
}

export function weightedMedian(items: { value: number; weight: number }[]): number | null {
  const v = items.filter((i) => Number.isFinite(i.value) && i.weight > 0).sort((a, b) => a.value - b.value)
  if (!v.length) return null
  const total = v.reduce((s, i) => s + i.weight, 0)
  let acc = 0
  for (const i of v) {
    acc += i.weight
    if (acc >= total / 2) return i.value
  }
  return v[v.length - 1]!.value
}

/** Highest rolling mean of `samples` over `window` consecutive samples (1 Hz-ish). */
export function bestRollingMean(samples: number[], window: number): { mean: number; start: number } | null {
  if (samples.length < window || window <= 0) return null
  let sum = 0
  let bad = 0
  let best = -Infinity
  let bestStart = -1
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!
    if (Number.isFinite(s)) sum += s
    else bad++
    if (i >= window) {
      const old = samples[i - window]!
      if (Number.isFinite(old)) sum -= old
      else bad--
    }
    if (i >= window - 1 && bad === 0 && sum / window > best) {
      best = sum / window
      bestStart = i - window + 1
    }
  }
  return bestStart < 0 ? null : { mean: best, start: bestStart }
}

export function fmtPace(secPerKm: number): string {
  const s = Math.round(secPerKm)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Share added to repeated-rep pace to approximate threshold pace (reps run harder than threshold). */
export const REP_TO_THRESHOLD = 1.04

/**
 * Find the fastest group of >= `minReps` hard run reps of 1-2 km whose paces sit
 * within 3% of each other (e.g. 3 x 1k @ 4:35). Returns the group's mean pace in
 * sec/km. Pure: takes `{distance, moving_time}` work intervals.
 */
export function bestRepGroup(
  reps: { distance: number; timeSec: number }[],
  minReps = 3,
): { paceSecPerKm: number; count: number } | null {
  const ok = reps
    .filter((r) => r.distance >= 950 && r.distance <= 2100 && r.timeSec > 0)
    .map((r) => (r.timeSec / r.distance) * 1000)
    .sort((a, b) => a - b)
  let best: { paceSecPerKm: number; count: number } | null = null
  for (let i = 0; i + minReps <= ok.length; i++) {
    const group = ok.filter((p) => p >= ok[i]! && p <= ok[i]! * 1.03)
    if (group.length >= minReps) {
      const mean = group.reduce((a, b) => a + b, 0) / group.length
      if (!best || mean < best.paceSecPerKm) best = { paceSecPerKm: mean, count: group.length }
    }
  }
  return best
}
