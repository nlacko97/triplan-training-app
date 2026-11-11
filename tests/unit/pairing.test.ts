import { describe, expect, it } from 'vitest'
import {
  bucketTrack,
  compareTracks,
  decidePair,
  isTimeCandidate,
  orderPair,
  PAIR,
  type PairCandidateSide,
  type Track,
} from '../../shared/pairing'
import { pairingPartners } from '../../server/services/friends/friendships'
import { activityStartMs, parseUtcStart } from '../../server/services/pairing/start'
import { trackFromStreams } from '../../server/services/pairing/tracks'

const T0 = Date.parse('2026-11-01T07:00:00Z')
const BASE = { lat: 46.77, lng: 23.59 } // Cluj-ish
const M_PER_DEG_LAT = 111_195

/** A point moving north-east along a bearing at `mps`, 1 Hz from `startOffsetSec`. */
function track(opts: {
  startMs?: number
  durationSec: number
  mps?: number
  offsetM?: number
  base?: { lat: number; lng: number }
  /** seconds between fixes (default 1) */
  every?: number
  /** diverge to a different road after this many seconds */
  divergeAfter?: number
  oval?: boolean
}): Track {
  const { durationSec, mps = 3, offsetM = 0, every = 1 } = opts
  const base = opts.base ?? BASE
  const time: number[] = []
  const lat: number[] = []
  const lng: number[] = []
  for (let t = 0; t <= durationSec; t += every) {
    const dist = t * mps
    let la: number
    let lo: number
    if (opts.oval) {
      // 400 m oval approximated as a circle of circumference 400 m.
      const r = 400 / (2 * Math.PI)
      const ang = (dist / 400) * 2 * Math.PI
      la = base.lat + (r * Math.sin(ang)) / M_PER_DEG_LAT
      lo = base.lng + (r * Math.cos(ang)) / (M_PER_DEG_LAT * Math.cos((base.lat * Math.PI) / 180))
    } else {
      const after = opts.divergeAfter !== undefined && t > opts.divergeAfter
      const along = after ? opts.divergeAfter! * mps : dist
      const away = after ? (t - opts.divergeAfter!) * mps : 0
      // main road runs north; the diverging branch runs east
      la = base.lat + along / M_PER_DEG_LAT
      lo = base.lng + (away + offsetM) / (M_PER_DEG_LAT * Math.cos((base.lat * Math.PI) / 180))
    }
    time.push(t)
    lat.push(la)
    lng.push(lo)
  }
  return { startMs: opts.startMs ?? T0, time, lat, lng }
}

const side = (id: number, user: string, startMs: number, elapsedSec: number, sport = 'run'): PairCandidateSide => ({
  workoutId: id,
  userId: user,
  sport,
  startMs,
  elapsedSec,
})

describe('pairing matcher', () => {
  it('1. same route, same time, 3 m apart → together, share ≈ 1', () => {
    const a = track({ durationSec: 3600 })
    const b = track({ durationSec: 3600, offsetM: 3 })
    const d = decidePair(side(1, 'a', T0, 3600), side(2, 'b', T0, 3600), a, b)
    expect(d.status).toBe('together')
    expect(d.method).toBe('gps')
    expect(d.stats.togetherShare).toBeGreaterThan(0.98)
    expect(d.togetherSec).toBeGreaterThan(3500)
  })

  it('2. B starts 30 min later → not a time candidate', () => {
    expect(isTimeCandidate(side(1, 'a', T0, 3600), side(2, 'b', T0 + 3600_000, 3600))).toBe(false)
    expect(isTimeCandidate(side(1, 'a', T0, 3600), side(2, 'b', T0 + 1800_000, 3600))).toBe(true)
  })

  it('time candidates need the same sport and different athletes', () => {
    expect(isTimeCandidate(side(1, 'a', T0, 3600), side(2, 'b', T0, 3600, 'bike'))).toBe(false)
    expect(isTimeCandidate(side(1, 'a', T0, 3600), side(2, 'a', T0, 3600))).toBe(false)
  })

  it('3. same time, 1 500 km apart → apart, share 0', () => {
    const a = track({ durationSec: 3000 })
    const b = track({ durationSec: 3000, base: { lat: 51.5, lng: -0.12 } })
    const d = decidePair(side(1, 'a', T0, 3000), side(2, 'b', T0, 3000), a, b)
    expect(d.status).toBe('apart')
    expect(d.stats.togetherShare).toBe(0)
  })

  it('4. same city, routes diverge after 2 min → apart', () => {
    const a = track({ durationSec: 3000 })
    const b = track({ durationSec: 3000, divergeAfter: 120 })
    const d = decidePair(side(1, 'a', T0, 3000), side(2, 'b', T0, 3000), a, b)
    expect(d.status).toBe('apart')
    expect(d.togetherSec).toBeLessThan(PAIR.minTogetherSec)
  })

  it('5. A joins B for the last 25 min of a 60 min run → together, share relative to A', () => {
    const b = track({ durationSec: 3600 })
    const joinAt = 35 * 60
    const aFull = track({ durationSec: 25 * 60 })
    // A walks the same road as B's last 25 minutes: shift by the distance B covered before A joined.
    const a: Track = {
      startMs: T0 + joinAt * 1000,
      time: aFull.time,
      lat: aFull.lat.map((la) => (la as number) + (joinAt * 3) / M_PER_DEG_LAT),
      lng: aFull.lng,
    }
    const d = decidePair(side(1, 'a', a.startMs, 25 * 60), side(2, 'b', T0, 3600), a, b)
    expect(d.status).toBe('together')
    expect(d.stats.togetherShare).toBeGreaterThan(0.98) // of the shorter (A), not B's 60 min
    expect(d.togetherSec).toBeGreaterThanOrEqual(1450)
  })

  it('6. joined for only 8 min → apart (below minTogetherSec)', () => {
    const b = track({ durationSec: 3600 })
    const joinAt = 50 * 60
    const aFull = track({ durationSec: 8 * 60 })
    const a: Track = {
      startMs: T0 + joinAt * 1000,
      time: aFull.time,
      lat: aFull.lat.map((la) => (la as number) + (joinAt * 3) / M_PER_DEG_LAT),
      lng: aFull.lng,
    }
    const d = decidePair(side(1, 'a', a.startMs, 8 * 60), side(2, 'b', T0, 3600), a, b)
    expect(d.togetherSec).toBeLessThan(PAIR.minTogetherSec)
    expect(d.status).toBe('apart')
  })

  it('7. two runners on a 400 m oval at 4:00 and 5:00 /km → together', () => {
    // 4:00/km = 4.17 m/s, 5:00/km = 3.33 m/s; same start. Gap grows to at most 200 m
    // (opposite sides) but they stay within 100 m for a good part of every lap ⇒ share ≥ 30 %.
    const a = track({ durationSec: 2400, mps: 1000 / 240, oval: true })
    const b = track({ durationSec: 2400, mps: 1000 / 300, oval: true })
    const d = decidePair(side(1, 'a', T0, 2400), side(2, 'b', T0, 2400), a, b)
    expect(d.stats.togetherShare).toBeGreaterThan(0.3)
    expect(d.status).toBe('together')
  })

  it('8. GPS dropout: B has fixes only every 30 s → still together', () => {
    const a = track({ durationSec: 3600 })
    const b = track({ durationSec: 3600, every: 30 })
    const d = decidePair(side(1, 'a', T0, 3600), side(2, 'b', T0, 3600), a, b)
    // Only the buckets where both have a fix are compared, so the share is relative to B's 121 fixes: ≈ 1.
    expect(d.status).toBe('together')
    expect(d.method).toBe('gps')
  })

  it('9. neither has GPS: close starts + big overlap → suggested; far starts → apart', () => {
    const near = decidePair(side(1, 'a', T0, 3600, 'swim'), side(2, 'b', T0 + 4 * 60_000, 3500, 'swim'), null, null)
    expect(near.status).toBe('suggested')
    expect(near.method).toBe('time')
    expect(near.togetherSec).toBeGreaterThan(3000)
    const far = decidePair(side(1, 'a', T0, 3600, 'swim'), side(2, 'b', T0 + 15 * 60_000, 3600, 'swim'), null, null)
    expect(far.status).toBe('apart')
    expect(far.method).toBe('time')
  })

  it('10. GPS on one side only → time path (never "together")', () => {
    const a = track({ durationSec: 3600 })
    const d = decidePair(side(1, 'a', T0, 3600), side(2, 'b', T0, 3600), a, null)
    expect(d.method).toBe('time')
    expect(d.status).toBe('suggested')
  })

  it('a track shorter than 60 buckets is not trusted as GPS', () => {
    const a = track({ durationSec: 200 })
    const b = track({ durationSec: 200 })
    expect(decidePair(side(1, 'a', T0, 900), side(2, 'b', T0, 900), a, b).method).toBe('time')
  })

  it('11. (0,0) and null fixes are ignored', () => {
    const t: Track = {
      startMs: T0,
      time: [0, 5, 10, 15, 20],
      lat: [46.7, 0, null, 46.71, 91],
      lng: [23.5, 0, 23.5, 23.5, 23.5],
    }
    expect(bucketTrack(t).size).toBe(2)
  })

  it('12. orderPair always returns the lower id first', () => {
    const x = side(9, 'a', T0, 100)
    const y = side(3, 'b', T0, 100)
    expect(orderPair(x, y).map((s) => s.workoutId)).toEqual([3, 9])
    expect(orderPair(y, x).map((s) => s.workoutId)).toEqual([3, 9])
  })

  it('results hold numbers only: no coordinates leak into stats', () => {
    const a = track({ durationSec: 1800 })
    const b = track({ durationSec: 1800, offsetM: 5 })
    const json = JSON.stringify(decidePair(side(1, 'a', T0, 1800), side(2, 'b', T0, 1800), a, b))
    expect(json).not.toMatch(/lat|lng|latlng/i)
    expect(compareTracks(a, b)).not.toHaveProperty('lat')
  })
})

describe('pairing eligibility (privacy)', () => {
  const f = (userA: string, userB: string, status: 'pending' | 'accepted', aShares: string, bShares: string) =>
    ({ userA, userB, status, aShares, bShares }) as Parameters<typeof pairingPartners>[1][number]

  it('13. only accepted friendships where both sides share at least sessions', () => {
    const rows = [
      f('a', 'b', 'accepted', 'sessions', 'sessions_load'),
      f('a', 'c', 'pending', 'sessions', 'sessions'),
      f('a', 'd', 'accepted', 'none', 'sessions'),
      f('e', 'a', 'accepted', 'sessions', 'none'),
      f('x', 'y', 'accepted', 'sessions', 'sessions'),
    ]
    expect(pairingPartners('a', rows)).toEqual(['b'])
    expect(pairingPartners('b', rows)).toEqual(['a'])
    expect(pairingPartners('d', rows)).toEqual([])
  })
})

describe('start times and streams', () => {
  it('parses intervals (Z) and Garmin GMT strings as UTC', () => {
    expect(parseUtcStart('2026-11-01T07:00:00Z')).toBe(T0)
    expect(parseUtcStart('2026-11-01 07:00:00')).toBe(T0)
    expect(parseUtcStart(null)).toBeNull()
    expect(activityStartMs({ source: 'garmin', raw: null, garminStartGmt: '2026-11-01 07:00:00' })).toBe(T0)
    expect(activityStartMs({ source: 'intervals', raw: { start_date: '2026-11-01T07:00:00Z' } })).toBe(T0)
    expect(activityStartMs({ source: 'intervals', raw: null })).toBeNull()
  })

  it('zips intervals latlng (data + data2) and rejects latitude-only', () => {
    const ok = trackFromStreams(T0, [
      { type: 'time', data: [0, 1, 2] },
      { type: 'latlng', data: [46.1, 46.2, 46.3], data2: [23.1, 23.2, 23.3] },
    ])
    expect(ok?.lat).toEqual([46.1, 46.2, 46.3])
    expect(ok?.lng).toEqual([23.1, 23.2, 23.3])
    expect(
      trackFromStreams(T0, [
        { type: 'time', data: [0, 1] },
        { type: 'latlng', data: [46.1, 46.2] },
      ]),
    ).toBeNull()
    const g = trackFromStreams(T0, { time: [0, 1], latlng: [[46.1, 23.1], [46.2, null]] })
    expect(g?.lng).toEqual([23.1, null])
  })
})
