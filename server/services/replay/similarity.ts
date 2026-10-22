/**
 * Same-route detection for the "Compare with…" ghost picker. Pure functions.
 *
 * Two activities are on the same route when ALL hold:
 *  1. start points within START_END_TOLERANCE_M (150 m) of each other,
 *  2. end points within the same tolerance,
 *  3. total distance within ±DISTANCE_TOLERANCE (10 %),
 *  4. route shapes overlap ≥ MIN_OVERLAP (70 %) on a coarse grid.
 *
 * Shape overlap: every track is rasterised onto a ~CELL_M grid (equirectangular,
 * deterministic, so the same spot always lands in the same cell). Overlap is the
 * fraction of A's cells that fall in B's cells-plus-one-ring-of-neighbours (GPS
 * drift tolerance), taken symmetrically (min of A→B, B→A) so a short loop
 * can't "match" a long ride that happens to contain it.
 */

export const START_END_TOLERANCE_M = 150
export const DISTANCE_TOLERANCE = 0.1
export const MIN_OVERLAP = 0.7
export const CELL_M = 120

const EARTH_R = 6371008.8
const M_PER_DEG_LAT = 111320

export type LatLng = [number, number]

export type RouteSignature = {
  start: LatLng
  end: LatLng
  /** Track length from GPS (m). */
  lengthM: number
  /** Recorded activity distance (m), when known — preferred for the ±10 % test. */
  distanceM: number | null
  /** Sorted unique grid-cell keys ("i:j"). */
  cells: string[]
}

export function haversine(a: LatLng, b: LatLng): number {
  const toRad = Math.PI / 180
  const dLat = (b[0] - a[0]) * toRad
  const dLng = (b[1] - a[1]) * toRad
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)))
}

function cellOf(p: LatLng): [number, number] {
  const y = p[0] * M_PER_DEG_LAT
  const x = p[1] * M_PER_DEG_LAT * Math.cos((p[0] * Math.PI) / 180)
  return [Math.floor(y / CELL_M), Math.floor(x / CELL_M)]
}

/** Cumulative polyline length in metres (same length as `pts`). */
export function cumulativeLength(pts: LatLng[]): number[] {
  const out = new Array(pts.length).fill(0) as number[]
  for (let i = 1; i < pts.length; i++) out[i] = out[i - 1]! + haversine(pts[i - 1]!, pts[i]!)
  return out
}

/**
 * Build a signature from a GPS track. Segments longer than a third of a cell
 * are densified so fast or sparsely-sampled tracks don't skip cells. Returns
 * null when there's no usable track (< 2 points or < 50 m long).
 */
export function buildSignature(pts: LatLng[], distanceM: number | null = null): RouteSignature | null {
  const clean = pts.filter(
    (p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && !(p[0] === 0 && p[1] === 0),
  )
  if (clean.length < 2) return null
  const cells = new Set<string>()
  let length = 0
  const add = (p: LatLng) => {
    const [i, j] = cellOf(p)
    cells.add(`${i}:${j}`)
  }
  add(clean[0]!)
  for (let k = 1; k < clean.length; k++) {
    const a = clean[k - 1]!
    const b = clean[k]!
    const d = haversine(a, b)
    length += d
    const steps = Math.ceil(d / (CELL_M / 3))
    for (let s = 1; s <= steps; s++) {
      const f = s / steps
      add([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])
    }
  }
  if (length < 50) return null
  return {
    start: clean[0]!,
    end: clean[clean.length - 1]!,
    lengthM: length,
    distanceM: distanceM && distanceM > 0 ? distanceM : null,
    cells: [...cells].sort(),
  }
}

/** Fraction of `a`'s cells that land within one cell of some cell in `b`. */
export function directedOverlap(a: string[], b: string[]): number {
  if (a.length === 0) return 0
  const bset = new Set(b)
  let hit = 0
  for (const key of a) {
    const [iS, jS] = key.split(':')
    const i = Number(iS)
    const j = Number(jS)
    let found = false
    for (let di = -1; di <= 1 && !found; di++) {
      for (let dj = -1; dj <= 1 && !found; dj++) {
        if (bset.has(`${i + di}:${j + dj}`)) found = true
      }
    }
    if (found) hit++
  }
  return hit / a.length
}

export function routeOverlap(a: RouteSignature, b: RouteSignature): number {
  return Math.min(directedOverlap(a.cells, b.cells), directedOverlap(b.cells, a.cells))
}

export type RouteComparison = {
  match: boolean
  startDistM: number
  endDistM: number
  /** |Δdistance| / reference distance. */
  distanceDelta: number
  overlap: number
}

export function compareRoutes(ref: RouteSignature, other: RouteSignature): RouteComparison {
  const startDistM = haversine(ref.start, other.start)
  const endDistM = haversine(ref.end, other.end)
  const refD = ref.distanceM ?? ref.lengthM
  const othD = other.distanceM ?? other.lengthM
  const distanceDelta = refD > 0 ? Math.abs(othD - refD) / refD : 1
  // Skip the (comparatively costly) raster overlap when the cheap gates fail.
  const cheapOk =
    startDistM <= START_END_TOLERANCE_M &&
    endDistM <= START_END_TOLERANCE_M &&
    distanceDelta <= DISTANCE_TOLERANCE
  const overlap = cheapOk ? routeOverlap(ref, other) : 0
  return {
    match: cheapOk && overlap >= MIN_OVERLAP,
    startDistM,
    endDistM,
    distanceDelta,
    overlap,
  }
}

/** Whether a recorded distance is within the ±10 % gate (cheap DB-side prefilter). */
export function distanceWithinTolerance(ref: number | null, other: number | null): boolean {
  if (!ref || !other || ref <= 0 || other <= 0) return false
  return Math.abs(other - ref) / ref <= DISTANCE_TOLERANCE
}
