/**
 * Pool swim → reps, ported from the analyze-training skill's swim-sets.mjs.
 *
 * Per-length data (time, stroke, strokes) is in `fit_summary.swim.lengths`.
 * Lengths have no timestamps, so rep boundaries come from the distance stream:
 * the distance holding still for ≥ 8 s is a wall rest. Without a stream, reps
 * fall back to stroke-type changes (drill ↔ swim).
 *
 * Reading rules carried into the output:
 *  - Garmin strokes are arm cycles; SR is cycles/min.
 *  - Drill-mode lengths record 0 strokes and evenly split times: rep level only.
 *  - Judge pacing on 100 m splits; single lengths are ±3–8 s noisy.
 *  - Length 1 after a rest gets a push-off: 1–2 strokes cheaper, not "started hard".
 *  - Lengths faster than 1:00/100 m mean length detection broke: rep totals only.
 *  - No HR: wrist HR in water is unreliable.
 */
import type { FitSwimLength } from '../sync/fitSummary'
import { clock, round } from './format'

/** Wall rests from intervals' time + distance streams, keyed by lengths completed. */
export function restsFromStreams(time: number[], distance: number[], poolM: number): Map<number, number> {
  const rests = new Map<number, number>()
  for (let i = 0; i < time.length; ) {
    let j = i
    while (j + 1 < time.length && distance[j + 1] === distance[i]) j++
    const dur = time[j]! - time[i]!
    if (dur >= 8) rests.set(Math.round(distance[i]! / poolM), Math.round(dur))
    i = j + 1
  }
  return rests
}

export type SwimRep = {
  distM: number
  time: string
  pace: string
  restSec: number
  mode: 'swim' | 'drill' | 'mixed'
  /** "time/strokes" per 100 m (swim mode only). */
  splits100?: string[]
  strokesPerLength?: number
  firstLengthStrokes?: number
  strokeRate?: number
  dpsM?: number
}

const hasStrokes = (l: FitSwimLength) => (l.strokes ?? 0) > 0

/** Lengths → reps: split at wall rests, or at drill ↔ swim changes without a stream. */
export function groupLengths(lengths: FitSwimLength[], rests: Map<number, number>): { lengths: FitSwimLength[]; rest: number }[] {
  const groups: { lengths: FitSwimLength[]; rest: number }[] = []
  let cur: FitSwimLength[] = []
  lengths.forEach((l, k) => {
    cur.push(l)
    const done = k + 1
    const next = lengths[k + 1]
    const typeChange = rests.size === 0 && next !== undefined && hasStrokes(next) !== hasStrokes(l)
    if (rests.has(done) || typeChange || k === lengths.length - 1) {
      groups.push({ lengths: cur, rest: rests.get(done) ?? 0 })
      cur = []
    }
  })
  return groups
}

export function buildSwimSets(lengths: FitSwimLength[], poolLengthM: number | null, rests: Map<number, number>) {
  const pool = poolLengthM && poolLengthM > 0 ? poolLengthM : 50
  const implausible = lengths.filter((l) => (l.sec / pool) * 100 < 60).length
  const groups = groupLengths(lengths, rests)

  const reps: SwimRep[] = groups.map(({ lengths: ls, rest }) => {
    const secs = ls.reduce((a, l) => a + l.sec, 0)
    const dist = ls.length * pool
    const rep: SwimRep = {
      distM: dist,
      time: clock(secs)!,
      pace: clock((secs / dist) * 100)!,
      restSec: rest,
      mode: ls.every(hasStrokes) ? 'swim' : ls.some(hasStrokes) ? 'mixed' : 'drill',
    }
    if (rep.mode === 'swim') {
      const per = Math.max(1, Math.round(100 / pool))
      rep.splits100 = []
      for (let i = 0; i < ls.length; i += per) {
        const g = ls.slice(i, i + per)
        rep.splits100.push(`${clock(g.reduce((a, l) => a + l.sec, 0))}/${g.reduce((a, l) => a + (l.strokes ?? 0), 0)}`)
      }
      const perLen = ls.reduce((a, l) => a + (l.strokes ?? 0), 0) / ls.length
      rep.strokesPerLength = round(perLen, 1)!
      rep.firstLengthStrokes = ls[0]!.strokes ?? undefined
      rep.strokeRate = round(ls.reduce((a, l) => a + ((l.strokes ?? 0) / l.sec) * 60, 0) / ls.length, 1)!
      rep.dpsM = round(pool / perLen, 2)!
      if (rep.splits100.length <= 1) delete rep.splits100
    }
    return rep
  })

  return {
    poolM: pool,
    lengths: lengths.length,
    totalM: lengths.length * pool,
    restDetection: rests.size ? ('distance stream' as const) : ('stroke-type change' as const),
    warning: implausible
      ? `${implausible} implausibly fast lengths: length detection broke, trust rep totals only`
      : undefined,
    reps: collapseMainSets(reps),
  }
}

export type SwimSetBlock = {
  set: string
  paces: string[]
  rests: number[]
  /** Averages by thirds of the set: where pace, stroke count and rate drift. */
  thirds: { pace: string; strokesPerLength: number | null; strokeRate: number | null; restSec: number }[]
}

const parseClock = (c: string) => c.split(':').reduce((a, p) => a * 60 + Number(p), 0)

/**
 * Six or more consecutive equal-distance swim reps (a main set like 25×100)
 * become one block with per-rep paces and averages by thirds, so a long set
 * stays small and the fade is visible at a glance.
 */
export function collapseMainSets(reps: SwimRep[]): (SwimRep | SwimSetBlock)[] {
  const out: (SwimRep | SwimSetBlock)[] = []
  for (let i = 0; i < reps.length; ) {
    let j = i
    while (j + 1 < reps.length && reps[j + 1]!.distM === reps[i]!.distM && reps[j + 1]!.mode === 'swim' && reps[i]!.mode === 'swim') j++
    const run = reps.slice(i, j + 1)
    if (run.length >= 6) {
      const third = Math.ceil(run.length / 3)
      const avg = (xs: (number | undefined)[]) => {
        const v = xs.filter((x): x is number => typeof x === 'number')
        return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
      }
      out.push({
        set: `${run.length}×${run[0]!.distM}`,
        paces: run.map((r) => r.pace),
        rests: run.map((r) => r.restSec),
        thirds: [0, 1, 2]
          .map((k) => run.slice(k * third, (k + 1) * third))
          .filter((g) => g.length)
          .map((g) => ({
            pace: clock(avg(g.map((r) => parseClock(r.pace)))!)!,
            strokesPerLength: round(avg(g.map((r) => r.strokesPerLength)), 1),
            strokeRate: round(avg(g.map((r) => r.strokeRate)), 1),
            restSec: Math.round(avg(g.map((r) => r.restSec)) ?? 0),
          })),
      })
    } else out.push(...run)
    i = j + 1
  }
  return out
}

export type SwimSets = ReturnType<typeof buildSwimSets>
