import type { CourseProfile, CourseSegment, CourseSource, ProfilePoint, RaceDistanceKey } from './types'

/**
 * Course handling — pure. GPX parsing, stream → profile, simplification,
 * gain/loss with hysteresis, segmentation for the physics/pace models, and
 * the standard-distance fallbacks.
 */

export const STANDARD_DISTANCES: Record<Exclude<RaceDistanceKey, 'custom'>, { swimM: number; bikeM: number; runM: number }> = {
  sprint: { swimM: 750, bikeM: 20_000, runM: 5_000 },
  olympic: { swimM: 1_500, bikeM: 40_000, runM: 10_000 },
  '70.3': { swimM: 1_900, bikeM: 90_000, runM: 21_097 },
  ironman: { swimM: 3_800, bikeM: 180_200, runM: 42_195 },
}

export function legDistances(
  distance: RaceDistanceKey,
  custom?: { swimKm?: number; bikeKm?: number; runKm?: number } | null,
): { swimM: number; bikeM: number; runM: number } {
  if (distance === 'custom') {
    return {
      swimM: Math.round((custom?.swimKm ?? 0) * 1000),
      bikeM: Math.round((custom?.bikeKm ?? 0) * 1000),
      runM: Math.round((custom?.runKm ?? 0) * 1000),
    }
  }
  return { ...STANDARD_DISTANCES[distance] }
}

/** Custom races are bucketed by bike distance (run distance when there is no bike leg) for the intensity model. */
export function effectiveDistanceKey(
  distance: RaceDistanceKey,
  bikeM: number,
  runM = 0,
): Exclude<RaceDistanceKey, 'custom'> {
  if (distance !== 'custom') return distance
  // Run-only races (5K … marathon) take the pacing class of the triathlon run they match.
  if (bikeM <= 0 && runM > 0) {
    if (runM <= 7_500) return 'sprint'
    if (runM <= 15_000) return 'olympic'
    if (runM <= 30_000) return '70.3'
    return 'ironman'
  }
  if (bikeM <= 25_000) return 'sprint'
  if (bikeM <= 60_000) return 'olympic'
  if (bikeM <= 120_000) return '70.3'
  return 'ironman'
}

/* ───────────────────────── geometry ───────────────────────── */

const EARTH_R = 6_371_000

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)))
}

export type GpxPoint = { lat: number; lon: number; ele: number | null }

/**
 * Minimal GPX parser (no DOM): reads `<trkpt>` (or `<rtept>`) lat/lon and the
 * nested `<ele>`. Handles both self-closing and nested point tags.
 */
export function parseGpx(text: string): { name: string | null; points: GpxPoint[] } {
  const nameMatch = text.match(/<name>\s*(?:<!\[CDATA\[)?([^<\]]+)(?:\]\]>)?\s*<\/name>/i)
  const pts: GpxPoint[] = []
  const re = /<(trkpt|rtept)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const attrs = m[2] ?? ''
    const lat = Number(attrs.match(/lat\s*=\s*["']([-\d.eE+]+)["']/)?.[1])
    const lon = Number(attrs.match(/lon\s*=\s*["']([-\d.eE+]+)["']/)?.[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
    const eleRaw = m[4]?.match(/<ele>\s*([-\d.eE+]+)\s*<\/ele>/i)?.[1]
    const ele = eleRaw !== undefined && Number.isFinite(Number(eleRaw)) ? Number(eleRaw) : null
    pts.push({ lat, lon, ele })
  }
  return { name: nameMatch?.[1]?.trim() ?? null, points: pts }
}

/** GPX points → cumulative distance + elevation arrays. */
export function gpxToStreams(points: GpxPoint[]): { distance: number[]; altitude: number[] } {
  const distance: number[] = []
  const altitude: number[] = []
  let d = 0
  let lastEle = points.find((p) => p.ele !== null)?.ele ?? 0
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    if (i > 0) {
      const q = points[i - 1]!
      d += haversineM(q.lat, q.lon, p.lat, p.lon)
    }
    if (p.ele !== null) lastEle = p.ele
    distance.push(d)
    altitude.push(lastEle)
  }
  return { distance, altitude }
}

/* ───────────────────────── resampling + smoothing ───────────────────────── */

/** Linear interpolation of elevation at distance `x` over sorted points. */
export function elevationAt(points: ProfilePoint[], x: number): number {
  if (points.length === 0) return 0
  if (x <= points[0]![0]) return points[0]![1]
  const last = points[points.length - 1]!
  if (x >= last[0]) return last[1]
  let lo = 0
  let hi = points.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (points[mid]![0] <= x) lo = mid
    else hi = mid
  }
  const a = points[lo]!
  const b = points[hi]!
  const t = b[0] === a[0] ? 0 : (x - a[0]) / (b[0] - a[0])
  return a[1] + t * (b[1] - a[1])
}

/** Resample (distance, altitude) streams at a fixed step, then centred moving-average smooth. */
export function resampleAndSmooth(
  distance: number[],
  altitude: number[],
  stepM = 50,
  smoothWindow = 5,
): ProfilePoint[] {
  const raw: ProfilePoint[] = []
  let lastD = -Infinity
  for (let i = 0; i < Math.min(distance.length, altitude.length); i++) {
    const d = distance[i]!
    const a = altitude[i]!
    if (!Number.isFinite(d) || !Number.isFinite(a)) continue
    if (d <= lastD) continue // GPS pauses / duplicate samples
    raw.push([d, a])
    lastD = d
  }
  if (raw.length < 2) return raw
  const start = raw[0]![0]
  const total = raw[raw.length - 1]![0] - start
  const n = Math.max(2, Math.floor(total / stepM) + 1)
  const res: ProfilePoint[] = []
  for (let i = 0; i < n; i++) {
    const x = Math.min(total, i * stepM)
    res.push([x, elevationAt(raw, x + start)])
  }
  if (res[res.length - 1]![0] < total) res.push([total, elevationAt(raw, total + start)])
  const half = Math.floor(smoothWindow / 2)
  return res.map(([x], i) => {
    let s = 0
    let c = 0
    for (let j = Math.max(0, i - half); j <= Math.min(res.length - 1, i + half); j++) {
      s += res[j]![1]
      c++
    }
    return [x, s / c] as ProfilePoint
  })
}

/** Gain/loss with a hysteresis threshold so GPS/baro noise doesn't inflate it. */
export function gainLoss(points: ProfilePoint[], thresholdM = 3): { gainM: number; lossM: number } {
  if (points.length < 2) return { gainM: 0, lossM: 0 }
  let gain = 0
  let loss = 0
  let ref = points[0]![1]
  for (const [, e] of points) {
    const diff = e - ref
    if (diff >= thresholdM) {
      gain += diff
      ref = e
    } else if (diff <= -thresholdM) {
      loss -= diff
      ref = e
    }
  }
  return { gainM: gain, lossM: loss }
}

/** Douglas–Peucker on (distance, elevation) with a vertical tolerance. */
export function simplifyProfile(points: ProfilePoint[], toleranceM = 1.5): ProfilePoint[] {
  if (points.length <= 2) return points.slice()
  const keep = new Uint8Array(points.length)
  keep[0] = 1
  keep[points.length - 1] = 1
  const stack: Array<[number, number]> = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const pa = points[a]!
    const pb = points[b]!
    let maxDev = 0
    let idx = -1
    for (let i = a + 1; i < b; i++) {
      const p = points[i]!
      const t = pb[0] === pa[0] ? 0 : (p[0] - pa[0]) / (pb[0] - pa[0])
      const dev = Math.abs(p[1] - (pa[1] + t * (pb[1] - pa[1])))
      if (dev > maxDev) {
        maxDev = dev
        idx = i
      }
    }
    if (idx > 0 && maxDev > toleranceM) {
      keep[idx] = 1
      stack.push([a, idx], [idx, b])
    }
  }
  return points.filter((_, i) => keep[i] === 1)
}

const round1 = (v: number) => Math.round(v * 10) / 10

/** Streams → stored course profile. Gain/loss measured before simplification. */
export function profileFromStreams(
  distance: number[],
  altitude: number[],
  opts: { source: CourseSource; name?: string | null; targetDistanceM?: number | null } = { source: 'gpx' },
): CourseProfile {
  let pts = resampleAndSmooth(distance, altitude, 50, 5)
  // Scale to the official leg distance when the file is a touch long/short
  // (GPS drift, start-line offsets) — keeps the course shape, fixes the length.
  const measured = pts[pts.length - 1]?.[0] ?? 0
  if (opts.targetDistanceM && measured > 0) {
    const k = opts.targetDistanceM / measured
    if (k > 0.85 && k < 1.15) pts = pts.map(([d, e]) => [d * k, e] as ProfilePoint)
  }
  const { gainM, lossM } = gainLoss(pts)
  const simplified = simplifyProfile(pts, 1.5).map(([d, e]) => [Math.round(d), round1(e)] as ProfilePoint)
  const eles = pts.map((p) => p[1])
  return {
    source: opts.source,
    name: opts.name ?? null,
    distanceM: Math.round(pts[pts.length - 1]?.[0] ?? 0),
    gainM: Math.round(gainM),
    lossM: Math.round(lossM),
    minEleM: Math.round(eles.length ? Math.min(...eles) : 0),
    maxEleM: Math.round(eles.length ? Math.max(...eles) : 0),
    points: simplified,
  }
}

export function profileFromGpx(text: string, targetDistanceM?: number | null): CourseProfile {
  const { name, points } = parseGpx(text)
  if (points.length < 2) throw new Error('GPX has no track points.')
  const { distance, altitude } = gpxToStreams(points)
  if ((distance[distance.length - 1] ?? 0) < 200) throw new Error('GPX track is shorter than 200 m.')
  return profileFromStreams(distance, altitude, { source: 'gpx', name, targetDistanceM })
}

/** Fallback when no GPX: a flat course at the standard leg distance. */
export function flatProfile(distanceM: number, elevationM = 0): CourseProfile {
  return {
    source: 'default',
    name: null,
    distanceM: Math.round(distanceM),
    gainM: 0,
    lossM: 0,
    minEleM: elevationM,
    maxEleM: elevationM,
    points: [
      [0, elevationM],
      [Math.round(distanceM), elevationM],
    ],
  }
}

/**
 * Rolling stand-in when only a total gain is known (back-testing a race with
 * no stored course): a sine with ~10 km waves whose summed climbing equals the
 * activity's elevation gain.
 */
export function syntheticProfile(distanceM: number, gainM: number, baseEleM = 0): CourseProfile {
  if (gainM < 10) return { ...flatProfile(distanceM, baseEleM), source: 'synthetic' }
  const waves = Math.max(1, Math.round(distanceM / 10_000))
  const amp = gainM / (2 * waves)
  const pts: ProfilePoint[] = []
  const step = 250
  for (let d = 0; d <= distanceM; d += step) {
    pts.push([d, baseEleM + amp - amp * Math.cos((2 * Math.PI * waves * d) / distanceM)])
  }
  if (pts[pts.length - 1]![0] < distanceM) pts.push([distanceM, baseEleM])
  const { lossM } = gainLoss(pts, 0.5)
  return {
    source: 'synthetic',
    name: null,
    distanceM: Math.round(distanceM),
    gainM: Math.round(gainM),
    lossM: Math.round(lossM),
    minEleM: Math.round(baseEleM),
    maxEleM: Math.round(baseEleM + 2 * amp),
    points: simplifyProfile(pts, 1).map(([d, e]) => [Math.round(d), round1(e)] as ProfilePoint),
  }
}

/** Mean elevation along the profile (for air density). */
export function meanElevation(profile: CourseProfile): number {
  const pts = profile.points
  if (pts.length < 2) return pts[0]?.[1] ?? 0
  let area = 0
  for (let i = 1; i < pts.length; i++) {
    area += ((pts[i]![1] + pts[i - 1]![1]) / 2) * (pts[i]![0] - pts[i - 1]![0])
  }
  const len = pts[pts.length - 1]![0] - pts[0]![0]
  return len > 0 ? area / len : pts[0]![1]
}

/**
 * Cut a profile into fixed-length segments. Grades are clamped to ±20 % so a
 * GPS spike can't produce an absurd wall.
 */
export function segmentProfile(profile: CourseProfile, stepM: number, totalM = profile.distanceM): CourseSegment[] {
  const out: CourseSegment[] = []
  const scale = profile.distanceM > 0 ? totalM / profile.distanceM : 1
  const pts = profile.points.map(([d, e]) => [d * scale, e] as ProfilePoint)
  for (let s = 0; s < totalM - 1; s += stepM) {
    const e = Math.min(totalM, s + stepM)
    const len = e - s
    if (len < 1) break
    const a = elevationAt(pts, s)
    const b = elevationAt(pts, e)
    const grade = Math.max(-20, Math.min(20, ((b - a) / len) * 100))
    out.push({ startM: s, endM: e, lengthM: len, gradePct: grade, eleStartM: a, eleEndM: b })
  }
  return out
}
