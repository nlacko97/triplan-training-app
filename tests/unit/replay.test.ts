import { describe, expect, it } from 'vitest'
import {
  alignSeriesByDistance,
  distanceAtTime,
  fracAtTime,
  fractionalIndexOf,
  gapAt,
  integrateDistance,
  monotone,
  timeAtDistance,
  timeAtFrac,
  type Track,
} from '../../server/services/replay/align'
import {
  buildSignature,
  compareRoutes,
  directedOverlap,
  distanceWithinTolerance,
  haversine,
  type LatLng,
} from '../../server/services/replay/similarity'
import { lapsFromSplits, parseIntervalLaps } from '../../server/services/replay/routes'

// ── helpers ────────────────────────────────────────────────────────────────
/** Constant-speed track: `n` samples one second apart at `v` m/s. */
function track(n: number, v: number, t0 = 0): Track {
  const time = Array.from({ length: n }, (_, i) => t0 + i)
  return { time, distance: time.map((_, i) => i * v) }
}

const M_PER_DEG = 111320

/** Walk a polyline from `origin` following [bearingDeg, metres] legs, a point every `step` m. */
function walk(origin: LatLng, legs: [number, number][], step = 10): LatLng[] {
  const pts: LatLng[] = [origin]
  let [lat, lng] = origin
  for (const [bearing, metres] of legs) {
    const b = (bearing * Math.PI) / 180
    const n = Math.max(1, Math.round(metres / step))
    for (let i = 0; i < n; i++) {
      const d = metres / n
      lat += (d * Math.cos(b)) / M_PER_DEG
      lng += (d * Math.sin(b)) / (M_PER_DEG * Math.cos((lat * Math.PI) / 180))
      pts.push([lat, lng])
    }
  }
  return pts
}

/** Offset every point by (dN, dE) metres plus deterministic jitter. */
function jitter(pts: LatLng[], dN: number, dE: number, amp = 6): LatLng[] {
  return pts.map(([la, lo], i) => {
    const jn = dN + amp * Math.sin(i * 1.7)
    const je = dE + amp * Math.cos(i * 2.3)
    return [la + jn / M_PER_DEG, lo + je / (M_PER_DEG * Math.cos((la * Math.PI) / 180))]
  })
}

// Făget-ish climb: out of town south, a few switchbacks.
const ORIGIN: LatLng = [46.7712, 23.5897]
const CLIMB = walk(ORIGIN, [[180, 1500], [150, 1200], [210, 900], [160, 2400], [200, 2900]])

// ── alignment ──────────────────────────────────────────────────────────────
describe('replay alignment', () => {
  it('fractionalIndexOf interpolates and resolves plateaus to their first sample', () => {
    expect(fractionalIndexOf([0, 10, 20, 30], 15)).toBeCloseTo(1.5)
    expect(fractionalIndexOf([0, 10, 10, 10, 20], 10)).toBe(1)
    expect(fractionalIndexOf([0, 10, 20], -5)).toBe(0)
    expect(fractionalIndexOf([0, 10, 20, 20], 99)).toBe(2)
  })

  it('maps time ↔ chart fraction through a gappy time stream', () => {
    // 0..4 then a 10 s pause, 15..19
    const tr: Track = { time: [0, 1, 2, 3, 4, 15, 16, 17, 18, 19], distance: null }
    expect(fracAtTime(tr, 0)).toBe(0)
    expect(fracAtTime(tr, 19)).toBe(1)
    expect(fracAtTime(tr, 16)).toBeCloseTo(6 / 9)
    expect(timeAtFrac(tr, 6 / 9)).toBeCloseTo(16)
    // inside the gap the index interpolates between sample 4 and 5
    expect(fracAtTime(tr, 9.5)).toBeCloseTo(4.5 / 9)
  })

  it('distance ↔ time round-trips', () => {
    const tr = track(101, 5) // 500 m in 100 s
    expect(distanceAtTime(tr, 40)).toBeCloseTo(200)
    expect(timeAtDistance(tr, 200)).toBeCloseTo(40)
    expect(timeAtDistance(tr, 501)).toBeNull()
    expect(distanceAtTime(tr, 1000)).toBeCloseTo(500) // clamped past the end
  })

  it('gap: faster athlete is ahead in metres and seconds', () => {
    const me = track(601, 5) // 5 m/s
    const ghost = track(601, 4) // 4 m/s
    const g = gapAt(me, ghost, 100)
    expect(g.meters).toBeCloseTo(100) // 500 vs 400 m
    // ghost reaches 500 m at 125 s → I'm 25 s ahead
    expect(g.seconds).toBeCloseTo(25)
    const back = gapAt(ghost, me, 100)
    expect(back.meters).toBeCloseTo(-100)
    // I (at 4 m/s) am at 400 m; the 5 m/s ghost passed 400 m at 80 s → 20 s behind
    expect(back.seconds).toBeCloseTo(-20)
  })

  it('gap time is null when ahead beyond the ghost finish', () => {
    const me = track(301, 5) // 1500 m
    const ghost = track(201, 5) // 1000 m, finished at 200 s
    const g = gapAt(me, ghost, 250)
    expect(g.meters).toBeCloseTo(250) // 1250 vs clamped 1000
    expect(g.seconds).toBeNull()
  })

  it('gap is null without distance streams', () => {
    const g = gapAt({ time: [0, 1, 2], distance: null }, track(3, 1), 1)
    expect(g).toEqual({ meters: null, seconds: null })
  })

  it('aligns a ghost metric by distance, not time', () => {
    const me = track(11, 10) // 0..100 m, 10 m/s
    const ghost = track(21, 5) // 0..100 m, 5 m/s (twice as long)
    // ghost "power" = its distance, so aligned output must equal my distance
    const ghostPower = ghost.distance!.slice()
    const aligned = alignSeriesByDistance(me, ghost, ghostPower)
    expect(aligned).toHaveLength(11)
    aligned.forEach((v, i) => expect(v).toBeCloseTo(i * 10))
  })

  it('nulls aligned values past the ghost distance', () => {
    const me = track(11, 10) // 100 m
    const ghost = track(6, 10) // 50 m
    const aligned = alignSeriesByDistance(me, ghost, ghost.distance!.slice())
    expect(aligned.slice(0, 6).every((v) => v !== null)).toBe(true)
    expect(aligned.slice(6).every((v) => v === null)).toBe(true)
  })

  it('falls back to time alignment without distance', () => {
    const me: Track = { time: [0, 1, 2, 3], distance: null }
    const ghost: Track = { time: [0, 1], distance: null }
    expect(alignSeriesByDistance(me, ghost, [7, 9])).toEqual([7, 9, null, null])
  })

  it('integrateDistance + monotone', () => {
    expect(integrateDistance([0, 2, 2, 4], [0, 1, 2, 3])).toEqual([0, 2, 4, 8])
    expect(monotone([0, 5, 4, 6])).toEqual([0, 5, 5, 6])
  })
})

// ── route similarity ───────────────────────────────────────────────────────
describe('route similarity', () => {
  const ref = buildSignature(CLIMB, 8900)!

  it('builds a signature with start/end/length', () => {
    expect(ref).not.toBeNull()
    expect(ref.lengthM).toBeGreaterThan(8800)
    expect(ref.lengthM).toBeLessThan(9000)
    expect(ref.cells.length).toBeGreaterThan(50)
    expect(buildSignature([[0, 0], [0, 0]])).toBeNull()
    expect(buildSignature([ORIGIN])).toBeNull()
  })

  it('matches the same climb recorded with GPS noise and a small offset', () => {
    const other = buildSignature(jitter(CLIMB, 25, -20), 8950)!
    const cmp = compareRoutes(ref, other)
    expect(cmp.startDistM).toBeLessThan(150)
    expect(cmp.overlap).toBeGreaterThan(0.9)
    expect(cmp.match).toBe(true)
  })

  it('rejects a different start point', () => {
    const shifted = walk([ORIGIN[0] + 400 / M_PER_DEG, ORIGIN[1]], [[180, 400]]).concat(CLIMB.slice(1))
    const cmp = compareRoutes(ref, buildSignature(shifted, 9300)!)
    expect(cmp.startDistM).toBeGreaterThan(150)
    expect(cmp.match).toBe(false)
  })

  it('rejects >10 % distance difference', () => {
    const cmp = compareRoutes(ref, buildSignature(CLIMB, 10200)!)
    expect(cmp.distanceDelta).toBeGreaterThan(0.1)
    expect(cmp.match).toBe(false)
  })

  it('rejects same start/end but a different road in between', () => {
    // Out east then back south-west to the same end — similar length, different shape.
    const end = CLIMB[CLIMB.length - 1]!
    const dN = (end[0] - ORIGIN[0]) * M_PER_DEG
    const dE = (end[1] - ORIGIN[1]) * M_PER_DEG * Math.cos((ORIGIN[0] * Math.PI) / 180)
    const detour = walk(ORIGIN, [[90, 3000], [180, Math.abs(dN)], [270, 3000 - dE]])
    const sig = buildSignature(detour, 8900)!
    const cmp = compareRoutes(ref, { ...sig, end: ref.end })
    expect(cmp.overlap).toBeLessThan(0.7)
    expect(cmp.match).toBe(false)
  })

  it('a short loop contained in a longer ride is not a match (symmetric overlap)', () => {
    const half = buildSignature(CLIMB.slice(0, Math.floor(CLIMB.length / 2)), 4450)!
    expect(directedOverlap(half.cells, ref.cells)).toBeGreaterThan(0.9)
    expect(directedOverlap(ref.cells, half.cells)).toBeLessThan(0.7)
  })

  it('matches repeated track sessions (400 m oval)', () => {
    // Approximate an oval: 8 legs of 50 m with 45° turns, ×10 laps.
    const lap: [number, number][] = Array.from({ length: 8 }, (_, i) => [i * 45, 50])
    const legs = Array.from({ length: 10 }, () => lap).flat()
    const a = buildSignature(walk(ORIGIN, legs, 5), 4000)!
    const b = buildSignature(jitter(walk(ORIGIN, legs, 5), 8, 8, 3), 4200)!
    expect(compareRoutes(a, b).match).toBe(true)
  })

  it('haversine and distance gate', () => {
    expect(haversine([46.77, 23.59], [46.78, 23.59])).toBeCloseTo(1112, -1)
    expect(distanceWithinTolerance(10000, 10900)).toBe(true)
    expect(distanceWithinTolerance(10000, 11100)).toBe(false)
    expect(distanceWithinTolerance(null, 100)).toBe(false)
  })
})

// ── laps ───────────────────────────────────────────────────────────────────
describe('replay laps', () => {
  it('parses intervals.icu icu_intervals relative to the first time sample', () => {
    const laps = parseIntervalLaps(
      [
        { start_time: 383, end_time: 767, type: 'WORK', distance: 1002, label: ' Rep 2 ' },
        { start_time: 0, end_time: 383, type: 'RECOVERY', distance: 1003 },
        { start_time: 'x', end_time: 1 },
      ],
      0,
    )
    expect(laps.map((l) => [l.start, l.end, l.type, l.label])).toEqual([
      [0, 383, 'RECOVERY', null],
      [383, 767, 'WORK', 'Rep 2'],
    ])
    expect(parseIntervalLaps([{ start_time: 0, end_time: 100 }], 0)).toEqual([])
    expect(parseIntervalLaps(null, 0)).toEqual([])
  })

  it('builds fallback laps from splits', () => {
    const split = (n: number, start: number, end: number, distanceM: number) => ({
      n, start, end, distanceM, movingSec: end - start, elapsedSec: end - start,
      avgPower: null, np: null, avgHr: null, maxHr: null, avgSpeed: distanceM / (end - start),
      gapSpeed: null, avgCadence: null, elevDeltaM: null,
    })
    const laps = lapsFromSplits([split(1, 0, 300, 1000), split(2, 300, 590, 1000), split(3, 590, 710, 400)])
    expect(laps.map((l) => [l.start, l.end])).toEqual([[0, 300], [300, 590], [590, 710]])
    expect(laps[2]!.stats?.distanceM).toBe(400)
    expect(laps[0]!.source).toBe('splits')
  })
})
