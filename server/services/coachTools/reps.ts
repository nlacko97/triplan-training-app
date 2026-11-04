import { detectWork, summarizeReps } from '../replay/analysis'
import type { ReplayLap } from '../replay/types'
import type { FitLapForm } from '../sync/fitSummary'
import type { SportType } from '../sync/normalize'
import { clock, round } from './format'
import type { SegmentStats } from './segments'

/**
 * Work reps for get_activity_detail, so a coach never reads interval paces off
 * 1 km auto-splits (a 3×1 km at 4:35 looks like 4:54 km splits once the
 * recoveries are averaged in). Laps come from intervals.icu's own interval
 * detection (/activity/{id}/intervals, every sport) or, without intervals.icu,
 * the watch's FIT laps (runs). Work vs recovery is decided by the same
 * detector as the activity page (replay/analysis.ts `detectWork`).
 */

/** FIT laps → laps on a cumulative timer clock (runs only carry FIT laps). */
export function lapsFromFit(fitLaps: FitLapForm[]): ReplayLap[] {
  let t = 0
  return fitLaps.map((l) => {
    const sec = l.timerSec ?? 0
    const lap: ReplayLap = {
      start: t,
      end: t + sec,
      type: 'LAP',
      label: null,
      distanceM: l.distanceM,
      source: 'intervals',
      stats: {
        movingSec: Math.round(sec),
        elapsedSec: Math.round(sec),
        distanceM: l.distanceM !== null ? Math.round(l.distanceM) : null,
        avgPower: l.avgPower,
        np: null,
        avgHr: l.avgHr,
        maxHr: null,
        avgSpeed: l.distanceM && sec ? l.distanceM / sec : null,
        gapSpeed: null,
        avgCadence: l.avgCadence,
        elevDeltaM: null,
      },
    }
    t += sec
    return lap
  })
}

export type RepsView = {
  source: 'intervals.icu' | 'watch laps'
  summary: string | null
  /** Mean rep intensity vs FTP / threshold pace, %. */
  pctOfThreshold: number | null
  /** Last rep vs first, %: negative = faded. */
  fadePct: number | null
  /** Highest HR reached inside any work rep (not the session max, which warm-up or a sprint can set). */
  maxHrInReps: number | null
  cols: string[]
  rows: (string | number | null)[][]
  note: string
}

function paceCell(sport: SportType, speed: number | null): string | null {
  if (!speed || speed <= 0) return null
  return sport === 'swim' ? `${clock(100 / speed)}/100m` : `${clock(1000 / speed)}/km`
}

export function buildReps(
  laps: ReplayLap[],
  sport: SportType,
  source: RepsView['source'],
  thresholds: { ftp: number | null; thresholdSpeed: number | null },
  /** Stream stats for a lap window (max HR of the rep itself); falls back to the lap's own numbers. */
  streamStats?: (lap: ReplayLap) => SegmentStats | null,
): RepsView | null {
  if (sport !== 'run' && sport !== 'bike' && sport !== 'swim') return null
  const det = detectWork(laps, sport)
  if (!det.structured || !det.work.length) return null
  const bike = sport === 'bike'
  const rows = det.work.slice(0, 30).map((i, n) => {
    const l = laps[i]!
    const s = l.stats
    const next = laps[i + 1]
    const restAfter = next && !det.work.includes(i + 1) ? Math.round(next.end - next.start) : null
    const dist = s?.distanceM ?? l.distanceM
    const maxHr = streamStats?.(l)?.maxHr ?? s?.maxHr ?? null
    return bike
      ? [n + 1, clock(s?.movingSec ?? l.end - l.start), dist ? round(dist / 1000, 2) : null, s?.avgPower ?? null, s?.np ?? null, s?.avgHr ?? null, maxHr !== null ? Math.round(maxHr) : null, restAfter]
      : sport === 'swim'
        ? [n + 1, clock(s?.movingSec ?? l.end - l.start), dist ? Math.round(dist) : null, paceCell(sport, s?.avgSpeed ?? null), restAfter]
        : // Actual pace: grade adjustment is unreliable on tracks and with fixed altitude.
          [n + 1, clock(s?.movingSec ?? l.end - l.start), dist ? Math.round(dist) : null, paceCell(sport, s?.avgSpeed ?? null), s?.avgHr ?? null, maxHr !== null ? Math.round(maxHr) : null, restAfter]
  })
  const rep = summarizeReps(laps, det.work, sport, thresholds)
  const repMaxes = det.work.map((i) => streamStats?.(laps[i]!)?.maxHr ?? laps[i]!.stats?.maxHr ?? null).filter((v): v is number => v !== null)
  const groups = rep?.groups
    .map((g) => `${g.count}×${g.distanceM ? (g.distanceM >= 1000 ? `${round(g.distanceM / 1000, 1)} km` : `${g.distanceM} m`) : clock(g.durationSec)}`)
    .join(' + ')
  return {
    source,
    summary: groups ?? null,
    pctOfThreshold: rep?.pctThreshold != null ? round(rep.pctThreshold * 100, 0) : null,
    fadePct: rep?.fadePct != null ? round(rep.fadePct, 1) : null,
    maxHrInReps: sport !== 'swim' && repMaxes.length ? Math.round(Math.max(...repMaxes)) : null,
    // No HR for swims: wrist HR in the pool is unreliable.
    cols: bike
      ? ['rep', 'time', 'km', 'avgW', 'npW', 'avgHr', 'maxHr', 'restAfterSec']
      : sport === 'swim'
        ? ['rep', 'time', 'm', 'pace', 'restAfterSec']
        : ['rep', 'time', 'm', 'pace', 'avgHr', 'maxHr', 'restAfterSec'],
    rows,
    note:
      'These are the work reps: quote rep paces/power from here, never from the km splits (splits average reps with recoveries). ' +
      'HR lags on short reps. maxHr is the peak inside that rep; for HR at the end of a rep, power peaks or an arbitrary window use get_activity_segments.',
  }
}
