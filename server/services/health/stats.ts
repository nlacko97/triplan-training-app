/** Small, dependency-free statistics helpers for the Health insights. */

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function nums(xs: Array<number | null | undefined>): number[] {
  return xs.filter(isNum)
}

export function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null
}

/** Sample standard deviation (n-1). */
export function sd(xs: number[]): number | null {
  if (xs.length < 2) return null
  const m = mean(xs)!
  return Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / (xs.length - 1))
}

/** Linear-interpolated percentile, p in 0..1. */
export function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const idx = (s.length - 1) * p
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  return s[lo]! + (s[hi]! - s[lo]!) * (idx - lo)
}

/** OLS slope of y on x. */
export function slope(xs: number[], ys: number[]): number | null {
  const n = xs.length
  if (n < 3) return null
  const mx = mean(xs)!
  const my = mean(ys)!
  let num = 0
  let den = 0
  for (let i = 0; i < n; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my)
    den += (xs[i]! - mx) ** 2
  }
  return den === 0 ? null : num / den
}

/**
 * Mann-Kendall trend statistic (normal approximation, tie-corrected).
 * Returns Z; |Z| >= 1.96 ~ significant at 5%. Needs >= 8 points.
 */
export function mannKendallZ(ys: number[]): number | null {
  const n = ys.length
  if (n < 8) return null
  let s = 0
  for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) s += Math.sign(ys[j]! - ys[i]!)
  const ties = new Map<number, number>()
  for (const y of ys) ties.set(y, (ties.get(y) ?? 0) + 1)
  let tieTerm = 0
  for (const t of ties.values()) if (t > 1) tieTerm += t * (t - 1) * (2 * t + 5)
  const varS = (n * (n - 1) * (2 * n + 5) - tieTerm) / 18
  if (varS <= 0) return null
  if (s > 0) return (s - 1) / Math.sqrt(varS)
  if (s < 0) return (s + 1) / Math.sqrt(varS)
  return 0
}

export function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length
  if (n < 3) return null
  const mx = mean(xs)!
  const my = mean(ys)!
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my)
    sxx += (xs[i]! - mx) ** 2
    syy += (ys[i]! - my) ** 2
  }
  const d = Math.sqrt(sxx * syy)
  return d === 0 ? null : sxy / d
}

/** Welch's t statistic for mean(a) - mean(b). */
export function welchT(a: number[], b: number[]): number | null {
  if (a.length < 2 || b.length < 2) return null
  const va = sd(a)! ** 2 / a.length
  const vb = sd(b)! ** 2 / b.length
  const d = Math.sqrt(va + vb)
  return d === 0 ? null : (mean(a)! - mean(b)!) / d
}

export function round(v: number, d = 1): number {
  const f = 10 ** d
  return Math.round(v * f) / f
}
