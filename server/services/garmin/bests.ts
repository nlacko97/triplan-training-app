import type { LoadSport } from '~~/shared/load'
import { bestRollingPower } from '../records/compute'
import { poolDistance, type FitStreams } from './streams'

/**
 * Per-activity best efforts from a Garmin FIT file, stored on
 * `garmin_activities.computed.bests` by the load pass (the streams are already
 * parsed there). They stand in for intervals.icu's power / pace curves for
 * Garmin-only athletes: the PR wall (records/streamCurves.ts) and the
 * threshold detector (thresholds/garminSource.ts) read them.
 *
 * Bump BESTS_VERSION when the maths or the grids change: the next Garmin sync
 * (or `garmin-sync.ts --recompute-local`) recomputes every activity.
 */
export const BESTS_VERSION = 1

/** Power windows (s): the PR wall's 5 s … 60 min plus the detector's 8 min. */
export const POWER_BEST_SECS = [5, 60, 300, 480, 1200, 1800, 3600]
/** Run distances (m): the PR wall's plus a grid the critical-speed fit picks from (2–18 min efforts). */
export const RUN_BEST_M = [400, 600, 800, 1000, 1200, 1500, 2000, 2500, 3000, 4000, 5000, 10000, 21097.5]
export const SWIM_BEST_M = [100, 200, 400, 1500]

export type GarminBests = {
  v: number
  /** Window seconds → best mean watts. */
  power?: Record<string, number>
  /** Metres → best elapsed seconds. */
  pace?: Record<string, number>
}

/**
 * Fastest elapsed time over `distM` from cumulative (time, distance) samples,
 * interpolating the end point. Null when the activity is shorter.
 */
export function bestTimeForDistance(time: number[], distance: Array<number | null>, distM: number): number | null {
  const t: number[] = []
  const d: number[] = []
  for (let i = 0; i < time.length; i++) {
    const v = distance[i]
    if (typeof v !== 'number' || !Number.isFinite(v)) continue
    // Cumulative distance never goes back; a glitch that does is dropped.
    if (d.length && v < d[d.length - 1]!) continue
    t.push(time[i]!)
    d.push(v)
  }
  if (d.length < 2 || d[d.length - 1]! - d[0]! < distM) return null
  let best = Infinity
  let j = 1
  for (let i = 0; i < d.length - 1; i++) {
    const target = d[i]! + distM
    if (j <= i) j = i + 1
    while (j < d.length && d[j]! < target) j++
    if (j >= d.length) break
    const span = d[j]! - d[j - 1]!
    const tEnd = span > 0 ? t[j - 1]! + ((t[j]! - t[j - 1]!) * (target - d[j - 1]!)) / span : t[j]!
    best = Math.min(best, tEnd - t[i]!)
  }
  return Number.isFinite(best) && best > 0 ? best : null
}

const round1 = (v: number) => Math.round(v * 10) / 10

/** Best efforts of one activity's own samples (a multisport leg already cut to its window). */
export function activityBests(s: FitStreams | null, sport: LoadSport): GarminBests {
  const out: GarminBests = { v: BESTS_VERSION }
  if (!s || s.time.length < 2) return out
  const watts = s.power
  if (sport === 'bike' && watts?.some((w) => w !== null && w > 0)) {
    const power: Record<string, number> = {}
    for (const secs of POWER_BEST_SECS) {
      const w = bestRollingPower(watts, s.time, secs)
      if (w) power[secs] = round1(w)
    }
    if (Object.keys(power).length) out.power = power
  }
  const distance = (sport === 'swim' ? poolDistance(s) : null) ?? s.distance
  if ((sport === 'run' || sport === 'swim') && distance.some((v) => v !== null && v > 0)) {
    const pace: Record<string, number> = {}
    for (const m of sport === 'run' ? RUN_BEST_M : SWIM_BEST_M) {
      const sec = bestTimeForDistance(s.time, distance, m)
      if (sec) pace[m] = round1(sec)
    }
    if (Object.keys(pace).length) out.pace = pace
  }
  return out
}
