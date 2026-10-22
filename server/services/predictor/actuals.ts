import type { ActualSplits, LegCalibration } from './types'

/**
 * Race-day actuals + calibration — pure. Turns a race date's activities (a
 * Garmin multisport arrives as separate swim / transition / bike / run rows)
 * into official-style splits, and learns per-leg correction factors from
 * predicted-vs-actual ratios across past races.
 */

export type RaceActivity = {
  sport: string
  /** Local naive start, e.g. 2026-08-30T12:19:04. */
  startTime: string | null
  elapsedSec: number | null
  movingSec: number | null
  distanceM: number | null
  elevationGainM: number | null
  avgPower: number | null
  weightedAvgPower: number | null
  ftpAtTime: number | null
  ctl: number | null
  isRace: boolean
}

export type DerivedRace = {
  splits: ActualSplits
  bike: RaceActivity
  run: RaceActivity
  swim: RaceActivity | null
  ftpAtTime: number | null
  ctl: number | null
}

const naiveMs = (s: string | null): number | null => {
  if (!s) return null
  const t = Date.parse(s.endsWith('Z') ? s : `${s}Z`)
  return Number.isFinite(t) ? t : null
}

/** Longest activity of `sport` whose distance is within [lo, hi] × expected. */
function pick(acts: RaceActivity[], sport: string, expectedM: number): RaceActivity | null {
  const c = acts
    .filter((a) => a.sport === sport && (a.elapsedSec ?? 0) > 0)
    .filter((a) => expectedM <= 0 || !a.distanceM || (a.distanceM >= expectedM * 0.7 && a.distanceM <= expectedM * 1.3))
    .sort((a, b) => (b.elapsedSec ?? 0) - (a.elapsedSec ?? 0))
  return c[0] ?? null
}

/**
 * Derive splits from the activities on a race date. Needs a bike and a run of
 * roughly the right length; swim optional. Transitions are the gaps between
 * one leg's end and the next leg's start (rejected when implausible).
 */
export function deriveActualsFromActivities(
  acts: RaceActivity[],
  expected: { swimM: number; bikeM: number; runM: number },
): DerivedRace | null {
  const bike = pick(acts, 'bike', expected.bikeM)
  const run = pick(acts, 'run', expected.runM)
  if (!bike || !run) return null
  const swim = expected.swimM > 0 ? pick(acts, 'swim', expected.swimM) : null
  const gap = (endMs: number | null, startMs: number | null): number | null => {
    if (endMs === null || startMs === null) return null
    const g = (startMs - endMs) / 1000
    return g > 10 && g < 1500 ? Math.round(g) : null
  }
  const bStart = naiveMs(bike.startTime)
  const bEnd = bStart !== null ? bStart + (bike.elapsedSec ?? 0) * 1000 : null
  const rStart = naiveMs(run.startTime)
  const sStart = swim ? naiveMs(swim.startTime) : null
  const sEnd = sStart !== null && swim ? sStart + (swim.elapsedSec ?? 0) * 1000 : null
  const splits: ActualSplits = {
    swimSec: swim?.elapsedSec ?? null,
    t1Sec: swim ? gap(sEnd, bStart) : null,
    bikeSec: bike.elapsedSec,
    t2Sec: gap(bEnd, rStart),
    runSec: run.elapsedSec,
    source: 'activities',
  }
  splits.totalSec =
    (splits.swimSec ?? 0) + (splits.t1Sec ?? 0) + (splits.bikeSec ?? 0) + (splits.t2Sec ?? 0) + (splits.runSec ?? 0)
  return { splits, bike, run, swim, ftpAtTime: bike.ftpAtTime, ctl: bike.ctl ?? run.ctl }
}

/* ───────────────────────── calibration ───────────────────────── */

const LIMITS: Record<keyof LegCalibration, [number, number]> = {
  swim: [0.88, 1.12],
  bike: [0.88, 1.12],
  run: [0.82, 1.15],
}

/**
 * Total evidence weight below which calibration is shrunk toward 1 (no
 * correction). One same-distance race (w = 1) gets full trust; two Olympic
 * races predicting a 70.3 (w = 0.1 each) only move the factor 0.2/0.5 = 40%
 * of the way — they used to set it outright because the weights normalised
 * away, and a hilly X-Man run on a flat synthetic course taught the model the
 * athlete runs 12% slower than he does.
 */
export const CALIBRATION_FULL_TRUST_WEIGHT = 0.5

/**
 * Per-leg correction = weighted geometric mean of (actual / predicted) over
 * past races, shrunk toward 1 when the evidence is thin, then clamped. Weights favour races of a similar distance (a 70.3 run
 * says more about an Ironman run than an Olympic run does). `rows` carry the
 * UNCALIBRATED prediction so factors never compound.
 */
export function learnCalibration(
  rows: Array<{
    w?: number
    swim?: [number, number | null]
    bike?: [number, number | null]
    run?: [number, number | null]
  }>,
): LegCalibration {
  const out: LegCalibration = { swim: 1, bike: 1, run: 1 }
  for (const leg of ['swim', 'bike', 'run'] as const) {
    let sw = 0
    let sl = 0
    for (const r of rows) {
      const x = r[leg]
      if (!x || x[0] <= 0 || !x[1] || x[1] <= 0) continue
      const w = r.w ?? 1
      sw += w
      sl += w * Math.log(x[1] / x[0])
    }
    if (sw > 0) {
      const factor = Math.exp(sl / Math.max(sw, CALIBRATION_FULL_TRUST_WEIGHT))
      out[leg] = Math.max(LIMITS[leg][0], Math.min(LIMITS[leg][1], factor))
    }
  }
  return out
}

const RANK: Record<string, number> = { sprint: 0, olympic: 1, '70.3': 2, ironman: 3 }

/** Weight of a past race (bucket `from`) when predicting bucket `to`. */
export function distanceWeight(from: string, to: string): number {
  const d = Math.abs((RANK[from] ?? 2) - (RANK[to] ?? 2))
  return d === 0 ? 1 : d === 1 ? 0.1 : 0.02
}
