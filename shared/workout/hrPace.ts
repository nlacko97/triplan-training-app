/**
 * The athlete's own heart-rate → running-speed relationship, so the builder
 * can say what pace an HR target means *for them* ("Z2 HR ≈ 6:20–5:20/km").
 *
 * Model: speed = a + b·HR. Over the aerobic-to-threshold range, speed rises
 * close to linearly with HR. Fitted by weighted least squares on steady laps,
 * then refitted once without outliers (|residual| > 2.5 SD: hills the GAP
 * correction missed, stops, HR spikes). Only trusted inside the HR range the
 * data covers.
 */

export type HrSpeedPoint = {
  hr: number
  /** Grade-adjusted speed, m/s. */
  speed: number
  /** Recency weight (1 = today). */
  weight: number
}

export type HrSpeedModel = {
  /** speed (m/s) = a + b × HR */
  a: number
  b: number
  /** HR range the fit is supported by (5th–95th percentile of the laps). */
  hrMin: number
  hrMax: number
  /** Residual SD in m/s. */
  sd: number
  n: number
  /** Days of history used. */
  windowDays: number
}

function wls(points: HrSpeedPoint[]): { a: number; b: number } | null {
  let sw = 0
  let sx = 0
  let sy = 0
  for (const p of points) {
    sw += p.weight
    sx += p.weight * p.hr
    sy += p.weight * p.speed
  }
  if (sw <= 0) return null
  const mx = sx / sw
  const my = sy / sw
  let sxx = 0
  let sxy = 0
  for (const p of points) {
    sxx += p.weight * (p.hr - mx) ** 2
    sxy += p.weight * (p.hr - mx) * (p.speed - my)
  }
  if (sxx <= 0) return null
  const b = sxy / sxx
  return { a: my - b * mx, b }
}

function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q
  const lo = Math.floor(i)
  const hi = Math.ceil(i)
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo)
}

export function fitHrSpeed(points: HrSpeedPoint[], windowDays: number): HrSpeedModel | null {
  if (points.length < 12) return null
  let fit = wls(points)
  if (!fit) return null
  const resid = (p: HrSpeedPoint) => p.speed - (fit!.a + fit!.b * p.hr)
  const sd0 = Math.sqrt(points.reduce((s, p) => s + resid(p) ** 2, 0) / points.length)
  const kept = points.filter((p) => Math.abs(resid(p)) <= 2.5 * sd0)
  fit = wls(kept) ?? fit
  // Physiologically, speed must rise with HR. A flat or negative slope means
  // the data doesn't span enough intensities to say anything.
  if (!(fit.b > 0.005)) return null
  const sd = Math.sqrt(kept.reduce((s, p) => s + (p.speed - (fit!.a + fit!.b * p.hr)) ** 2, 0) / kept.length)
  const hrs = kept.map((p) => p.hr).sort((x, y) => x - y)
  return {
    a: fit.a,
    b: fit.b,
    hrMin: Math.round(quantile(hrs, 0.05)),
    hrMax: Math.round(quantile(hrs, 0.95)),
    sd,
    n: kept.length,
    windowDays,
  }
}

/** Predicted speed (m/s) at a heart rate, or null outside the supported range (±5 bpm slack). */
export function speedAtHr(model: HrSpeedModel, hr: number): number | null {
  if (hr < model.hrMin - 5 || hr > model.hrMax + 5) return null
  const v = model.a + model.b * hr
  return v > 0 ? v : null
}
