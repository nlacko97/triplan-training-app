/**
 * Replay / ghost alignment math — pure, dependency-free, shared by the server
 * and the client (imported from the activity page via `~~/server/...`).
 *
 * Vocabulary
 *  - A *track* is one activity's (downsampled) streams: `time[i]` seconds and
 *    optionally `distance[i]` metres, sample-aligned with every other stream.
 *  - The *playhead* is elapsed seconds since the first sample (`t`, 0…total).
 *  - Stream charts index by sample fraction (`frac` = i / (n-1)), so we convert
 *    between `t` and `frac` through the (possibly gappy) time stream.
 *  - The ghost is aligned by DISTANCE: at the same elapsed `t`, whoever has
 *    covered more metres is ahead. Chart traces are aligned by distance too, so
 *    the ghost's power on the climb lines up with yours on the climb.
 */

export type Track = {
  time: number[]
  distance: number[] | null
}

/**
 * Fractional index where a non-decreasing series reaches `x` (clamped to the
 * ends). Flat runs (stopped at a light) resolve to their FIRST sample, so
 * "when did I reach 3 km" answers the moment you arrived, not when you left.
 */
export function fractionalIndexOf(xs: number[], x: number): number {
  const n = xs.length
  if (n === 0) return 0
  if (x <= xs[0]!) return 0
  if (x >= xs[n - 1]!) {
    // first index of the final plateau
    let i = n - 1
    while (i > 0 && xs[i - 1]! >= xs[n - 1]!) i--
    return i
  }
  // first index with xs[i] >= x
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (xs[mid]! >= x) hi = mid
    else lo = mid + 1
  }
  const i1 = lo
  const i0 = i1 - 1
  const x0 = xs[i0]!
  const x1 = xs[i1]!
  if (x1 === x0) return i1
  return i0 + (x - x0) / (x1 - x0)
}

/** Linear interpolation of `ys` at a fractional index. Nulls are skipped to the nearest neighbour. */
export function valueAtIndex(ys: (number | null)[], fi: number): number | null {
  const n = ys.length
  if (n === 0 || !Number.isFinite(fi)) return null
  const c = Math.max(0, Math.min(n - 1, fi))
  const i0 = Math.floor(c)
  const i1 = Math.min(n - 1, i0 + 1)
  const a = ys[i0]
  const b = ys[i1]
  if (a == null && b == null) return null
  if (a == null) return b!
  if (b == null) return a
  return a + (b - a) * (c - i0)
}

/** Total elapsed seconds covered by a track. */
export function trackDuration(track: Track): number {
  const n = track.time.length
  return n > 1 ? track.time[n - 1]! - track.time[0]! : 0
}

/** Elapsed seconds → fractional sample index. */
export function indexAtTime(track: Track, t: number): number {
  if (track.time.length === 0) return 0
  return fractionalIndexOf(track.time, track.time[0]! + t)
}

/** Elapsed seconds → chart fraction (0…1). */
export function fracAtTime(track: Track, t: number): number {
  const n = track.time.length
  if (n < 2) return 0
  return Math.max(0, Math.min(1, indexAtTime(track, t) / (n - 1)))
}

/** Chart fraction (0…1) → elapsed seconds. */
export function timeAtFrac(track: Track, frac: number): number {
  const n = track.time.length
  if (n < 2) return 0
  const v = valueAtIndex(track.time, Math.max(0, Math.min(1, frac)) * (n - 1))
  return (v ?? track.time[0]!) - track.time[0]!
}

/** Metres covered at elapsed `t` (null when the track has no distance). Clamped past the end. */
export function distanceAtTime(track: Track, t: number): number | null {
  if (!track.distance || track.distance.length === 0) return null
  return valueAtIndex(track.distance, indexAtTime(track, t))
}

/** Elapsed seconds when the track first reached `d` metres; null if it never did. */
export function timeAtDistance(track: Track, d: number): number | null {
  const dist = track.distance
  if (!dist || dist.length === 0) return null
  const total = dist[dist.length - 1]!
  if (d > total + 1e-6) return null
  const fi = fractionalIndexOf(dist, d)
  const v = valueAtIndex(track.time, fi)
  return v === null ? null : v - track.time[0]!
}

/** Total metres covered by a track (null without distance). */
export function trackDistance(track: Track): number | null {
  const d = track.distance
  return d && d.length ? d[d.length - 1]! : null
}

export type Gap = {
  /** Metres you are ahead of the ghost (+) or behind (−) at the same elapsed time. */
  meters: number | null
  /**
   * Seconds you are ahead (+) or behind (−): how much later (earlier) the ghost
   * reached the spot you're at now. Null once you're past the ghost's finish
   * distance and the ghost has also finished (no meaningful time gap).
   */
  seconds: number | null
}

/**
 * Gap between `main` and `ghost` at elapsed time `t`, distance-aligned.
 * Falls back to nulls when either track lacks distance.
 */
export function gapAt(main: Track, ghost: Track, t: number): Gap {
  const dm = distanceAtTime(main, t)
  const dg = distanceAtTime(ghost, t)
  if (dm === null || dg === null) return { meters: null, seconds: null }
  const meters = dm - dg
  // When did the ghost reach the spot you're at now? Later than t → you're
  // ahead by that much; earlier → behind. Null if the ghost never got there.
  const tg = timeAtDistance(ghost, dm)
  const seconds = tg === null ? null : tg - t
  return { meters, seconds }
}

/**
 * Re-sample a ghost metric onto the main track's sample grid by distance:
 * out[i] = ghost value at the moment the ghost had covered main.distance[i].
 * Beyond the ghost's total distance the output is null. Without distance on
 * either side we fall back to elapsed-time alignment.
 */
export function alignSeriesByDistance(
  main: Track,
  ghost: Track,
  ghostValues: (number | null)[],
): (number | null)[] {
  const n = main.time.length
  const out: (number | null)[] = new Array(n).fill(null)
  if (ghostValues.length === 0 || ghost.time.length === 0) return out
  const gd = ghost.distance
  const md = main.distance
  if (md && gd && gd.length === ghostValues.length) {
    const gTotal = gd[gd.length - 1]!
    for (let i = 0; i < n; i++) {
      const d = md[i]!
      if (d > gTotal + 1e-6) continue
      out[i] = valueAtIndex(ghostValues, fractionalIndexOf(gd, d))
    }
    return out
  }
  // Time alignment fallback.
  const gDur = trackDuration(ghost)
  const g0 = ghost.time[0]!
  const m0 = main.time[0] ?? 0
  for (let i = 0; i < n; i++) {
    const t = main.time[i]! - m0
    if (t > gDur) continue
    const fi = fractionalIndexOf(ghost.time, g0 + t)
    out[i] = valueAtIndex(ghostValues, (fi / Math.max(1, ghost.time.length - 1)) * (ghostValues.length - 1))
  }
  return out
}

/**
 * Cumulative distance from a velocity stream (m/s) and time stream (s). Used
 * when intervals.icu doesn't ship a `distance` stream.
 */
export function integrateDistance(velocity: number[], time: number[]): number[] {
  const n = Math.min(velocity.length, time.length)
  const out: number[] = new Array(n).fill(0)
  for (let i = 1; i < n; i++) {
    const dt = Math.max(0, Math.min(30, time[i]! - time[i - 1]!))
    const v = Math.max(0, velocity[i] ?? 0)
    out[i] = out[i - 1]! + v * dt
  }
  return out
}

/** Force a series to be non-decreasing (GPS distance can twitch backwards). */
export function monotone(xs: number[]): number[] {
  const out = xs.slice()
  for (let i = 1; i < out.length; i++) if (out[i]! < out[i - 1]!) out[i] = out[i - 1]!
  return out
}
