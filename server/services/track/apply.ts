import type { FitSummary } from '../sync/fitSummary'
import type { ReplayLap } from '../replay/types'
import { correctLapDistances, isCorrected, ratioBetweenTimes, type TrackFix } from '~~/shared/track/fix'

/**
 * Readers' side of the track correction: put the corrected distances on laps
 * read from the FIT summary or from intervals.icu. Identity without a
 * correction, so callers can always pass the row's `track_fix`.
 */

/** FIT laps with corrected distances (and step length, which the watch derives from the same speed). */
export function correctFitSummary(fit: FitSummary | null, fix: TrackFix | null | undefined): FitSummary | null {
  if (!fit || fit.status !== 'ok' || !isCorrected(fix) || !fit.laps?.length) return fit
  const fixed = correctLapDistances(fix, fit.laps.map((l) => l.distanceM))
  return {
    ...fit,
    laps: fit.laps.map((l, k) => {
      const d = fixed[k] ?? l.distanceM
      const r = l.distanceM && d ? d / l.distanceM : 1
      return { ...l, distanceM: d, stepLengthM: l.stepLengthM !== null ? Math.round(l.stepLengthM * r * 1000) / 1000 : null }
    }),
  }
}

/**
 * Laps on the stream clock (intervals.icu intervals, splits): scale distance
 * and speeds by corrected ÷ watch distance over the lap's own time window.
 * `time0` is the stream's first timestamp (laps are relative to it).
 */
export function correctReplayLaps(laps: ReplayLap[], fix: TrackFix | null | undefined, time0 = 0): ReplayLap[] {
  if (!isCorrected(fix)) return laps
  return laps.map((l) => {
    const r = ratioBetweenTimes(fix, l.start + time0, l.end + time0)
    if (r === null) return l
    const scale = (v: number | null) => (v === null ? null : v * r)
    return {
      ...l,
      distanceM: l.distanceM !== null ? Math.round(l.distanceM * r) : null,
      stats: l.stats
        ? {
            ...l.stats,
            distanceM: l.stats.distanceM !== null ? Math.round(l.stats.distanceM * r) : null,
            avgSpeed: scale(l.stats.avgSpeed),
            gapSpeed: scale(l.stats.gapSpeed),
          }
        : null,
    }
  })
}

/**
 * Per-sample speed on the corrected distance: the watch's speed × the local
 * corrected ÷ watch distance ratio over ±15 samples.
 */
export function correctVelocity(velocity: number[], rawDist: number[], fixedDist: number[]): number[] {
  const n = velocity.length
  const w = 15
  return velocity.map((v, i) => {
    const a = Math.max(0, i - w)
    const b = Math.min(n - 1, i + w)
    const dr = (rawDist[b] ?? 0) - (rawDist[a] ?? 0)
    const dc = (fixedDist[b] ?? 0) - (fixedDist[a] ?? 0)
    const r = dr > 5 ? Math.min(1.4, Math.max(0.6, dc / dr)) : 1
    return v * r
  })
}
