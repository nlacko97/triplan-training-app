/**
 * 400 m track geometry, pure. A standard track (World Athletics) is two
 * 84.39 m straights joined by semicircles; lane 1's running line sits
 * 0.30 m outside the 36.5 m kerb radius (exactly 400 m), every other lane's
 * line 0.20 m outside its inner line, lanes 1.22 m wide.
 */

export const STRAIGHT_M = 84.39
const HALF = STRAIGHT_M / 2
const KERB_R = 36.5
const LANE_W = 1.22
export const MAX_LANE = 8

/** Running-line radius of a lane, metres. */
export function laneRadiusM(lane: number): number {
  return lane <= 1 ? KERB_R + 0.3 : KERB_R + LANE_W * (lane - 1) + 0.2
}

/** One lap of a lane: 400 m in lane 1, 407.04 m in lane 2, +7.67 m per lane after that. */
export function laneLengthM(lane: number): number {
  return 4 * HALF + 2 * Math.PI * laneRadiusM(lane)
}

/** The lane whose lap length is closest to `lapM` (to read a Track Run watch's lane setting). */
export function laneFromLapLength(lapM: number): number {
  let best = 1
  for (let l = 2; l <= MAX_LANE; l++) if (Math.abs(laneLengthM(l) - lapM) < Math.abs(laneLengthM(best) - lapM)) best = l
  return best
}

export type XY = [number, number]

/** Equirectangular projection to metres around (lat0, lng0): plenty for a few hundred metres. */
export function projector(lat0: number, lng0: number): (lat: number, lng: number) => XY {
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 110_540
  return (lat, lng) => [(lng - lng0) * kx, (lat - lat0) * ky]
}

export type StadiumFit = {
  /** Centre in the projected frame, metres. */
  cx: number
  cy: number
  /** Rotation of the long axis, radians. */
  theta: number
  /** Fitted radius: where the GPS trace sits, NOT a lane estimate (watch GPS drifts outward). */
  radiusM: number
  residualP50M: number
  residualP90M: number
}

/** Point in the stadium's own frame (long axis on x). */
export function toStadium(fit: Pick<StadiumFit, 'cx' | 'cy' | 'theta'>, p: XY): XY {
  const x = p[0] - fit.cx
  const y = p[1] - fit.cy
  const c = Math.cos(fit.theta)
  const s = Math.sin(fit.theta)
  return [x * c + y * s, -x * s + y * c]
}

/** Distance from a stadium-frame point to the oval of radius r. */
export function residualM([x, y]: XY, r: number): number {
  if (Math.abs(x) <= HALF) return Math.abs(Math.abs(y) - r)
  return Math.abs(Math.hypot(x - Math.sign(x) * HALF, y) - r)
}

/**
 * Position around the oval as a fraction of a lap, [0, 1). Parameterised on
 * lane 1's shape so equal fractions are equal running distance in any lane
 * up to a constant; only differences between samples are used.
 */
export function lapFraction([x, y]: XY): number {
  const r = laneRadiusM(1)
  const P = 4 * HALF + 2 * Math.PI * r
  let s: number
  if (x > HALF) s = 2 * HALF + r * (Math.atan2(y, x - HALF) + Math.PI / 2)
  else if (x < -HALF) {
    let a = Math.atan2(y, x + HALF)
    if (a < 0) a += 2 * Math.PI
    s = 4 * HALF + Math.PI * r + r * (a - Math.PI / 2)
  } else s = y < 0 ? x + HALF : 2 * HALF + Math.PI * r + (HALF - x)
  return (((s / P) % 1) + 1) % 1
}

function quantile(sorted: number[], q: number): number {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]! : Infinity
}

const CLUSTER_R = 110

/**
 * Fit a stadium to a GPS trace. Finds the densest 110 m cluster (mean shift
 * from spread-out seeds, so a warm-up off the track doesn't move it), takes
 * the long axis from PCA, then refines centre, angle and radius on the median
 * residual. Returns null when no cluster has enough points to be laps.
 */
export function fitStadium(points: XY[]): StadiumFit | null {
  if (points.length < 120) return null
  const seedStep = Math.max(1, Math.floor(points.length / 60))
  let best: { c: XY; n: number } | null = null
  for (let k = 0; k < points.length; k += seedStep) {
    let c: XY = points[k]!
    let n = 0
    for (let it = 0; it < 10; it++) {
      let sx = 0
      let sy = 0
      n = 0
      for (const p of points) {
        if (Math.abs(p[0] - c[0]) > CLUSTER_R || Math.abs(p[1] - c[1]) > CLUSTER_R) continue
        if (Math.hypot(p[0] - c[0], p[1] - c[1]) > CLUSTER_R) continue
        sx += p[0]
        sy += p[1]
        n++
      }
      if (!n) break
      const next: XY = [sx / n, sy / n]
      const moved = Math.hypot(next[0] - c[0], next[1] - c[1])
      c = next
      if (moved < 0.5) break
    }
    if (!best || n > best.n) best = { c, n }
  }
  if (!best || best.n < 120) return null
  const cluster = points.filter((p) => Math.hypot(p[0] - best!.c[0], p[1] - best!.c[1]) <= CLUSTER_R)
  let sxx = 0
  let syy = 0
  let sxy = 0
  for (const p of cluster) {
    const x = p[0] - best.c[0]
    const y = p[1] - best.c[1]
    sxx += x * x
    syy += y * y
    sxy += x * y
  }
  const theta0 = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const sample = cluster.filter((_, i) => i % Math.max(1, Math.floor(cluster.length / 400)) === 0)

  const score = (cx: number, cy: number, theta: number, r: number) => {
    const res = sample.map((p) => residualM(toStadium({ cx, cy, theta }, p), r)).sort((a, b) => a - b)
    return quantile(res, 0.5)
  }
  let top = { cx: best.c[0], cy: best.c[1], theta: theta0, r: 40, s: Infinity }
  // Coarse then fine search around the cluster mean.
  for (const [span, step, rStep, aSpan] of [[12, 3, 0.5, 0.08], [3, 0.5, 0.1, 0.02]] as const) {
    const base = { ...top }
    for (let dx = -span; dx <= span + 1e-9; dx += step) {
      for (let dy = -span; dy <= span + 1e-9; dy += step) {
        for (let da = -aSpan; da <= aSpan + 1e-9; da += aSpan / 2) {
          const rLo = span === 12 ? 33 : base.r - 1
          const rHi = span === 12 ? 50 : base.r + 1
          for (let r = rLo; r <= rHi + 1e-9; r += rStep) {
            const s = score(base.cx + dx, base.cy + dy, base.theta + da, r)
            if (s < top.s) top = { cx: base.cx + dx, cy: base.cy + dy, theta: base.theta + da, r, s }
          }
        }
      }
    }
  }
  const res = cluster.map((p) => residualM(toStadium(top, p), top.r)).sort((a, b) => a - b)
  return {
    cx: top.cx,
    cy: top.cy,
    theta: top.theta,
    radiusM: Math.round(top.r * 10) / 10,
    residualP50M: quantile(res, 0.5),
    residualP90M: quantile(res, 0.9),
  }
}
