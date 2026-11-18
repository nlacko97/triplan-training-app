import { describe, expect, it } from 'vitest'
import { laneFromLapLength, laneLengthM, laneRadiusM, lapFraction, STRAIGHT_M } from '../../shared/track/geometry'
import {
  applyTrackFix,
  buildTrackFix,
  correctDistanceStream,
  correctedBestEfforts,
  correctLapDistances,
  ratioBetweenTimes,
  snappedLane,
  withLane,
  type DistanceFields,
  type TrackInput,
} from '../../shared/track/fix'

const LAT0 = 46.77
const LNG0 = 23.57
const KX = 111_320 * Math.cos((LAT0 * Math.PI) / 180)
const KY = 110_540

/** Deterministic noise so tests never flake. */
function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296 - 0.5
  }
}

/**
 * A point `s` metres around the oval of radius r (counter-clockwise from the
 * start of the home straight), drawn at radius `out` (GPS drifting outward
 * while the runner stays in lane).
 */
function ovalPoint(s: number, r: number, out = r): [number, number] {
  const A = STRAIGHT_M / 2
  const P = 4 * A + 2 * Math.PI * r
  let u = ((s % P) + P) % P
  if (u < 2 * A) return [u - A, -out]
  u -= 2 * A
  if (u < Math.PI * r) { const a = -Math.PI / 2 + u / r; return [A + out * Math.cos(a), out * Math.sin(a)] }
  u -= Math.PI * r
  if (u < 2 * A) return [A - u, out]
  u -= 2 * A
  const a = Math.PI / 2 + u / r
  return [-A + out * Math.cos(a), out * Math.sin(a)]
}

type Opts = { laps: number; lane?: number; biasM?: number; noiseM?: number; speed?: number; warmupM?: number; rotate?: number; reverse?: boolean }

/** Simulate a 1 Hz recording: a straight warm-up off the track, then laps; the watch distance is the GPS path length. */
function session(o: Opts): TrackInput & { trueM: number; trackStartT: number } {
  const speed = o.speed ?? 4
  const r = laneRadiusM(o.lane ?? 1)
  const noise = rng(7)
  const pts: [number, number][] = []
  const warm = o.warmupM ?? 0
  for (let s = warm; s > 0; s -= speed) pts.push([-STRAIGHT_M / 2 - s * 0.6, -r - s * 0.8]) // a straight road onto the track
  const warmPts = pts.length
  const lapLen = laneLengthM(o.lane ?? 1)
  const total = o.laps * lapLen
  for (let s = 0; s <= total; s += speed) {
    const [x, y] = ovalPoint(o.reverse ? -s : s, r, r + (o.biasM ?? 0))
    pts.push([x, y])
  }
  const rot = o.rotate ?? 0.6
  // GPS error: a slow wander (about 1 min correlation) plus a little white noise.
  let wx = 0
  let wy = 0
  const amp = o.noiseM ?? 0
  const wander = pts.map(() => {
    wx = wx * 0.98 + noise() * amp * 0.5
    wy = wy * 0.98 + noise() * amp * 0.5
    return [wx, wy] as const
  })
  const lat: number[] = []
  const lng: number[] = []
  const dist: number[] = []
  let cum = 0
  let prev: [number, number] | null = null
  for (const [k, [x0, y0]] of pts.entries()) {
    const x = x0 * Math.cos(rot) - y0 * Math.sin(rot) + wander[k]![0] + noise() * amp * 0.6
    const y = x0 * Math.sin(rot) + y0 * Math.cos(rot) + wander[k]![1] + noise() * amp * 0.6
    if (prev) cum += Math.hypot(x - prev[0], y - prev[1])
    prev = [x, y]
    lat.push(LAT0 + y / KY)
    lng.push(LNG0 + x / KX)
    dist.push(cum)
  }
  return { time: pts.map((_, i) => i), lat, lng, distance: dist, trueM: total + warm, trackStartT: warmPts }
}

describe('track geometry', () => {
  it('lane lengths follow the World Athletics markings', () => {
    expect(laneLengthM(1)).toBeCloseTo(400, 1)
    expect(laneLengthM(2)).toBeCloseTo(407.04, 1)
    expect(laneLengthM(8)).toBeCloseTo(453.0, 0)
    expect(laneFromLapLength(415)).toBe(3)
  })
  it('lapFraction walks once around the oval', () => {
    const fr = Array.from({ length: 40 }, (_, k) => lapFraction(ovalPoint(k * 10, laneRadiusM(1))))
    let total = 0
    for (let k = 1; k < fr.length; k++) total += ((fr[k]! - fr[k - 1]! + 1.5) % 1) - 0.5
    expect(total).toBeCloseTo(390 / 400, 2)
  })
})

describe('buildTrackFix', () => {
  it('a drifting, noisy wrist watch: counts the laps and corrects the distance', () => {
    // 10 laps in lane 1; GPS sits 5 m outside and wanders, like a Venu 3 on a track.
    const s = session({ laps: 10, biasM: 5, noiseM: 5 })
    const fix = buildTrackFix(s)
    expect(fix.status).toBe('corrected')
    expect(fix.lapsOnTrack).toBeGreaterThan(9.9)
    expect(fix.lapsOnTrack).toBeLessThan(10.1)
    expect(s.distance!.at(-1)! / 4000).toBeGreaterThan(1.08) // the watch read long
    expect(Math.abs(fix.correctedTotalM! - 4000)).toBeLessThan(25)
  })
  it('keeps an off-track warm-up at the watch distance', () => {
    const s = session({ laps: 6, biasM: 4, noiseM: 5, warmupM: 1200 })
    const fix = buildTrackFix(s)
    expect(fix.status).toBe('corrected')
    const watchWarmup = s.distance![s.trackStartT]!
    expect(Math.abs(fix.correctedTotalM! - (2400 + watchWarmup))).toBeLessThan(30)
  })
  it('counts clockwise laps too', () => {
    const fix = buildTrackFix(session({ laps: 5, biasM: 4, noiseM: 5, reverse: true }))
    expect(fix.lapsOnTrack).toBeGreaterThan(4.9)
  })
  it('a Track Run watch (snapped trace) is trusted and its lane read back', () => {
    const s = session({ laps: 8, lane: 3, noiseM: 0.2 })
    const fix = buildTrackFix(s)
    expect(fix.status).toBe('device')
    expect(fix.lane).toBe(3)
    expect(fix.laneSource).toBe('device')
  })
  it('a clean GPS trace within 3% is left alone unless the athlete picks a lane', () => {
    const fix = buildTrackFix(session({ laps: 8, lane: 2, biasM: 0.5, noiseM: 1.6 }))
    expect(fix.status).toBe('within')
    const lane2 = withLane(fix, 2)
    expect(withLane(lane2, "watch").status).toBe("within")
    expect(withLane(fix, null, 2).status).toBe("within")
    expect(lane2.status).toBe('corrected')
    expect(Math.abs(lane2.correctedTotalM! - 8 * laneLengthM(2))).toBeLessThan(20)
  })
  it('a road run is not a track', () => {
    const noise = rng(3)
    const n = 1500
    const lat: number[] = []
    const lng: number[] = []
    for (let i = 0; i < n; i++) {
      lat.push(LAT0 + (i * 3.2 + noise() * 4) / KY)
      lng.push(LNG0 + (Math.sin(i / 90) * 400 + noise() * 4) / KX)
    }
    const fix = buildTrackFix({ time: lat.map((_, i) => i), lat, lng, distance: null })
    expect(fix.status).toBe('not_track')
  })
  it('a loop that is not a 400 m oval is not a track', () => {
    // 1 km circular park loop, 5 times.
    const lat: number[] = []
    const lng: number[] = []
    for (let i = 0; i < 1250; i++) {
      const a = (i * 4) / 159
      lat.push(LAT0 + (159 * Math.sin(a)) / KY)
      lng.push(LNG0 + (159 * Math.cos(a)) / KX)
    }
    expect(buildTrackFix({ time: lat.map((_, i) => i), lat, lng, distance: null }).status).toBe('not_track')
  })
  it('no GPS', () => {
    expect(buildTrackFix({ time: [0, 1, 2], lat: [null, null, null], lng: [null, null, null], distance: [0, 3, 6] }).status).toBe('no_gps')
  })
})

describe('snappedLane (Track Run mode)', () => {
  it('reads one lane from identical laps', () => {
    expect(snappedLane([415.3, 415.4, 415.3, 415.5, 415.4])).toBe(3)
  })
  it('survives lane changes: warm-up in lane 6, test in lane 1, cool-down in lane 2', () => {
    // The Oct 31 5 km TT, watch lap lengths.
    const laps = [438.3, 440.2, 438.2, 437.6, 439.5, 497.0, 400.6, 400.0, 400.1, 399.9, 399.9, 399.7, 400.0, 399.6, 400.9, 403.5, 399.6, 400.1, 389.0, 407.6, 403.8, 407.9, 412.2]
    expect(snappedLane(laps)).toBe(1)
  })
  it('wrist GPS laps are not snapped', () => {
    // Emma's Sep 17 laps: a clean GPS day, 0.8% lap-to-lap spread.
    expect(snappedLane([404.1, 401.2, 407.9, 398.4, 404.3, 410.2, 396.8, 405.5, 402.0, 399.1, 408.8, 403.6])).toBeNull()
    expect(snappedLane([444.1, 431.2, 457.9, 438.4, 449.3, 425.2])).toBeNull()
  })
})

describe('using a fix', () => {
  const s = session({ laps: 10, biasM: 5, noiseM: 5 })
  const fix = buildTrackFix(s)
  const factor = fix.correctedTotalM! / fix.rawTotalM

  it('maps a distance stream and watch laps', () => {
    const stream = correctDistanceStream(fix, s.distance as number[])
    expect(Math.abs(stream.at(-1)! - fix.correctedTotalM!)).toBeLessThan(1)
    const laps = correctLapDistances(fix, [1000, 1000, 1000, null])
    expect(laps[0]! / 1000).toBeCloseTo(factor, 1)
    expect(laps[3]).toBeNull()
  })
  it('gives the ratio over a time window', () => {
    expect(ratioBetweenTimes(fix, 100, 600)!).toBeCloseTo(factor, 1)
  })
  it('best efforts come from the corrected distance', () => {
    const best = correctedBestEfforts(fix, [1000, 3000])
    // Constant 4 m/s on the true distance: 1000 m in ~250 s.
    expect(Math.abs(best[0]!.timeSec - 250)).toBeLessThan(6)
    expect(best[1]!.distanceM).toBe(3000)
  })
  it('patches and un-patches a normalized activity', () => {
    const a: DistanceFields = { distanceM: fix.rawTotalM, movingTimeSec: 1000, avgSpeed: fix.rawTotalM / 1000, paceSecondsPerKm: 230, gradeAdjustedPaceSecondsPerKm: 228 }
    const fixed = applyTrackFix(a, fix)
    expect(fixed.distanceM).toBe(Math.round(fix.correctedTotalM!))
    expect(fixed.distanceDeviceM).toBe(fix.rawTotalM)
    expect(fixed.paceSecondsPerKm).toBe(Math.round(230 / factor))
    // Idempotent, and reversible.
    expect(applyTrackFix(fixed, fix)).toEqual(fixed)
    const undone = applyTrackFix(fixed, null)
    expect(undone).toEqual({ ...a, distanceDeviceM: null, trackCorrection: null })
  })
})

