/**
 * Activity pairing ("trained together"): the pure matcher. No DB, no I/O.
 * Plan: docs/plans/activity-pairing.md.
 *
 * Stage 1 (`isTimeCandidate`): same sport, different athletes, wall-clock
 * overlap of at least 10 minutes.
 * Stage 2 (`decidePair`): put both GPS tracks on one UTC clock in 5 s buckets,
 * and count the buckets where the athletes were within 100 m. Together =
 * at least 600 s close AND at least 30 % of the shorter activity. Without GPS
 * on both sides the result is only ever `suggested` (starts within 10 min and
 * overlap of at least 70 % of the shorter activity); a person confirms it.
 *
 * PRIVACY: coordinates are inputs only. Nothing returned here contains a
 * latitude or longitude; `PairStats` holds seconds, metres and shares.
 */

export const PAIRING_VERSION = 1

export const PAIR = {
  minOverlapSec: 600,
  bucketSec: 5,
  closeM: 100,
  minTogetherSec: 600,
  minTogetherShare: 0.3,
  timeOnlyMaxStartGapSec: 600,
  timeOnlyMinOverlapShare: 0.7,
  /** A track needs this many 5 s buckets (5 min) before GPS is trusted. */
  minTrackBuckets: 60,
} as const

export type PairCandidateSide = {
  workoutId: number
  userId: string
  sport: string
  startMs: number
  elapsedSec: number
}

/** `time[i]` is seconds since `startMs`; lat/lng may hold nulls. */
export type Track = { startMs: number; time: number[]; lat: Array<number | null>; lng: Array<number | null> }

export type PairStats = {
  overlapSec: number
  startGapSec: number
  // GPS only:
  commonSec?: number
  medianSepM?: number
  p90SepM?: number
  togetherShare?: number
  firstTogetherMs?: number
  lastTogetherMs?: number
}

export type PairDecision = {
  status: 'together' | 'suggested' | 'apart'
  method: 'gps' | 'time'
  togetherSec: number
  stats: PairStats
}

export function timeOverlapSec(a: PairCandidateSide, b: PairCandidateSide): number {
  const start = Math.max(a.startMs, b.startMs)
  const end = Math.min(a.startMs + a.elapsedSec * 1000, b.startMs + b.elapsedSec * 1000)
  return Math.max(0, Math.round((end - start) / 1000))
}

export function isTimeCandidate(a: PairCandidateSide, b: PairCandidateSide): boolean {
  return (
    a.userId !== b.userId &&
    !!a.sport &&
    a.sport === b.sport &&
    a.elapsedSec > 0 &&
    b.elapsedSec > 0 &&
    timeOverlapSec(a, b) >= PAIR.minOverlapSec
  )
}

/** Lower id first, so callers always write `workoutA < workoutB`. */
export function orderPair<T extends { workoutId: number }>(x: T, y: T): [T, T] {
  return x.workoutId <= y.workoutId ? [x, y] : [y, x]
}

export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000
  const rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad
  const dLng = (lng2 - lng1) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

function validFix(la: number | null | undefined, lo: number | null | undefined): la is number {
  if (typeof la !== 'number' || typeof lo !== 'number') return false
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return false
  if (la < -90 || la > 90 || lo < -180 || lo > 180) return false
  if (la === 0 && lo === 0) return false
  return true
}

/**
 * Absolute-UTC bucket index (`floor(utcSeconds / bucketSec)`) → last fix in
 * that bucket. Null and (0,0) fixes are skipped.
 */
export function bucketTrack(t: Track, bucketSec: number = PAIR.bucketSec): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>()
  const n = Math.min(t.time.length, t.lat.length, t.lng.length)
  for (let i = 0; i < n; i++) {
    const la = t.lat[i]
    const lo = t.lng[i]
    const sec = t.time[i]
    if (typeof sec !== 'number' || !Number.isFinite(sec)) continue
    if (!validFix(la, lo)) continue
    const utcSec = Math.floor(t.startMs / 1000) + sec
    out.set(Math.floor(utcSec / bucketSec), [la as number, lo as number])
  }
  return out
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!
}

export type TrackComparison = {
  commonSec: number
  medianSepM: number
  p90SepM: number
  togetherShare: number
  togetherSec: number
  firstTogetherMs: number | null
  lastTogetherMs: number | null
}

export function compareTracks(a: Track, b: Track): TrackComparison {
  const ba = bucketTrack(a)
  const bb = bucketTrack(b)
  const seps: number[] = []
  let close = 0
  let first: number | null = null
  let last: number | null = null
  for (const [k, pa] of ba) {
    const pb = bb.get(k)
    if (!pb) continue
    const d = haversineM(pa[0], pa[1], pb[0], pb[1])
    seps.push(d)
    if (d < PAIR.closeM) {
      close++
      const ms = k * PAIR.bucketSec * 1000
      if (first === null || ms < first) first = ms
      if (last === null || ms > last) last = ms
    }
  }
  seps.sort((x, y) => x - y)
  const shorter = Math.min(ba.size, bb.size)
  return {
    commonSec: seps.length * PAIR.bucketSec,
    medianSepM: Math.round(quantile(seps, 0.5)),
    p90SepM: Math.round(quantile(seps, 0.9)),
    togetherShare: shorter ? Math.round((close / shorter) * 1000) / 1000 : 0,
    togetherSec: close * PAIR.bucketSec,
    firstTogetherMs: first,
    lastTogetherMs: last === null ? null : last + PAIR.bucketSec * 1000,
  }
}

export function decidePair(
  a: PairCandidateSide,
  b: PairCandidateSide,
  ta: Track | null,
  tb: Track | null,
): PairDecision {
  const overlapSec = timeOverlapSec(a, b)
  const startGapSec = Math.round(Math.abs(a.startMs - b.startMs) / 1000)
  const base: PairStats = { overlapSec, startGapSec }

  if (ta && tb && bucketTrack(ta).size >= PAIR.minTrackBuckets && bucketTrack(tb).size >= PAIR.minTrackBuckets) {
    const c = compareTracks(ta, tb)
    const together = c.togetherSec >= PAIR.minTogetherSec && c.togetherShare >= PAIR.minTogetherShare
    const stats: PairStats = {
      ...base,
      commonSec: c.commonSec,
      medianSepM: c.medianSepM,
      p90SepM: c.p90SepM,
      togetherShare: c.togetherShare,
    }
    if (together && c.firstTogetherMs !== null && c.lastTogetherMs !== null) {
      stats.firstTogetherMs = c.firstTogetherMs
      stats.lastTogetherMs = c.lastTogetherMs
    }
    return { status: together ? 'together' : 'apart', method: 'gps', togetherSec: c.togetherSec, stats }
  }

  const shorter = Math.min(a.elapsedSec, b.elapsedSec)
  const suggested =
    shorter > 0 &&
    startGapSec <= PAIR.timeOnlyMaxStartGapSec &&
    overlapSec / shorter >= PAIR.timeOnlyMinOverlapShare
  return { status: suggested ? 'suggested' : 'apart', method: 'time', togetherSec: suggested ? overlapSec : 0, stats: base }
}
