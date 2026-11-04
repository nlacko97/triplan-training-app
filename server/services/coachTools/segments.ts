import type { ReplayLap } from '../replay/types'
import type { StreamFields } from './streams'
import { clock, isNum, round } from './format'

/**
 * Stats for a stretch of an activity, straight from the 1 Hz streams: the
 * numbers a session summary cannot give (max HR *of the reps*, HR at the end of
 * rep 3, peak power of a hill repeat). Used for the rep table in
 * get_activity_detail and by get_activity_segments.
 */

export type SegmentStats = {
  seconds: number
  distanceM: number | null
  avgHr: number | null
  maxHr: number | null
  /** Mean HR over the last 30 s of the segment (where HR actually settles). */
  endHr: number | null
  avgPower: number | null
  maxPower: number | null
  avgCadence: number | null
  /** Mean speed over moving samples, m/s. */
  speed: number | null
}

const END_WINDOW_SEC = 30

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

/** Index of the first sample with time ≥ t (binary search on the sorted time channel). */
function lowerBound(time: number[], t: number): number {
  let lo = 0
  let hi = time.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (time[mid]! < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function segmentStats(f: StreamFields, startSec: number, endSec: number): SegmentStats | null {
  const i0 = lowerBound(f.time, startSec)
  const i1 = Math.min(f.time.length - 1, lowerBound(f.time, endSec) - 1)
  if (i1 <= i0) return null
  const slice = (a: number[] | null) => (a ? a.slice(i0, i1 + 1) : null)
  const hr = slice(f.hr)?.filter((v) => v > 30) ?? []
  const watts = slice(f.watts)
  const cad = slice(f.cadence)?.filter((v) => v > 0) ?? []
  const vel = slice(f.velocity)?.filter((v) => v > 0.5) ?? []
  const endFrom = lowerBound(f.time, f.time[i1]! - END_WINDOW_SEC)
  const endHr = f.hr ? f.hr.slice(Math.max(endFrom, i0), i1 + 1).filter((v) => v > 30) : []
  const dist = f.distance ? f.distance[i1]! - f.distance[i0]! : null
  return {
    seconds: f.time[i1]! - f.time[i0]!,
    distanceM: dist !== null && dist > 0 ? dist : null,
    avgHr: mean(hr),
    maxHr: hr.length ? Math.max(...hr) : null,
    endHr: mean(endHr),
    avgPower: watts ? mean(watts) : null,
    maxPower: watts?.length ? Math.max(...watts) : null,
    avgCadence: mean(cad),
    speed: mean(vel),
  }
}

/** Compact, model-facing view of one segment. */
export function segmentView(s: SegmentStats, sport: string) {
  const pace =
    s.speed && s.speed > 0
      ? sport === 'swim'
        ? `${clock(100 / s.speed)}/100m`
        : sport === 'bike'
          ? null
          : `${clock(1000 / s.speed)}/km`
      : null
  return {
    time: clock(s.seconds),
    m: s.distanceM ? Math.round(s.distanceM) : null,
    pace,
    speedKmh: sport === 'bike' && s.speed ? round(s.speed * 3.6, 1) : null,
    avgHr: round(s.avgHr),
    maxHr: round(s.maxHr),
    endHr: round(s.endHr),
    avgW: round(s.avgPower),
    maxW: round(s.maxPower),
    cadence: round(s.avgCadence),
  }
}

/** Summary across several segments (e.g. all work reps): time-weighted means, overall peaks. */
export function aggregate(stats: SegmentStats[]) {
  const total = stats.reduce((a, s) => a + s.seconds, 0)
  const weighted = (pick: (s: SegmentStats) => number | null) => {
    let sum = 0
    let w = 0
    for (const s of stats) {
      const v = pick(s)
      if (isNum(v)) {
        sum += v * s.seconds
        w += s.seconds
      }
    }
    return w ? sum / w : null
  }
  const peak = (pick: (s: SegmentStats) => number | null) => {
    const vs = stats.map(pick).filter(isNum)
    return vs.length ? Math.max(...vs) : null
  }
  return {
    totalTime: clock(total),
    avgHr: round(weighted((s) => s.avgHr)),
    maxHr: round(peak((s) => s.maxHr)),
    avgW: round(weighted((s) => s.avgPower)),
    maxW: round(peak((s) => s.maxPower)),
  }
}

export type LapLike = Pick<ReplayLap, 'start' | 'end'>
