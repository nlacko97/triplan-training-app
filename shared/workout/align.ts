import type { ResolvedStep, TargetKind } from './resolve'
import { HR_TARGET_MIN_SEC } from './level'

/**
 * Planned steps vs. recorded laps.
 *
 * A Garmin that ran the workout on the watch records one lap per workout step,
 * so the usual case is a 1:1 match by order. Real files are messier: a manual
 * lap press splits a step in two, a skipped step leaves the next lap looking
 * too long, the watch adds a trailing lap on stop. So the two sequences are
 * aligned with a small dynamic program (like diffing text), where matching
 * costs the log-ratio of the lengths and skipping a step / ignoring a lap
 * costs a fixed penalty. Order is always preserved. A step may also absorb two
 * consecutive laps (manual lap press).
 */

export type ActualLap = {
  /** Indexes into the original lap list (two entries after a merge). */
  indexes: number[]
  start: number
  end: number
  /** Elapsed seconds (what the lap timer shows) – used to align. */
  elapsedSec: number
  /** Moving seconds – the denominator for pace. */
  movingSec: number
  distanceM: number | null
  /** m/s, moving. */
  avgSpeed: number | null
  avgPower: number | null
  avgHr: number | null
}

export type PairKind = 'matched' | 'skipped' | 'extra'
export type Verdict = 'hit' | 'under' | 'over' | 'none'

export type AlignedPair = {
  kind: PairKind
  /** Index into the resolved timeline, null for an extra lap. */
  stepIndex: number | null
  step: ResolvedStep | null
  lap: ActualLap | null
  /** For matched pairs with a target: how the lap compares. `none` = no target to judge. */
  verdict: Verdict
  /** The measured value in the target's native unit (W, bpm, m/s). */
  actual: number | null
  /** Signed % beyond the nearest band edge (+ = harder than planned, 0 inside the band). */
  deviationPct: number | null
  /** (lap − step) / step, for time or distance, as a signed %. */
  lengthDeltaPct: number | null
  /** 0–1 intensity compliance. Null when nothing to judge. */
  score: number | null
  /** Several laps were joined to cover this step. */
  merged: boolean
}

export type AlignSummary = {
  steps: number
  laps: number
  targeted: number
  hit: number
  under: number
  over: number
  skipped: number
  extra: number
  merged: number
  /** Duration-weighted share of planned (targeted) time that was done on target; skipped = 0. */
  compliance: number | null
}

export type AlignResult = {
  pairs: AlignedPair[]
  summary: AlignSummary
  /** exact: 1:1; adjusted: some laps merged/ignored or steps skipped; poor: not step-by-step. */
  quality: 'exact' | 'adjusted' | 'poor'
  notes: string[]
}

export type LapInput = {
  start: number
  end: number
  stats: {
    movingSec: number | null
    elapsedSec: number
    distanceM: number | null
    avgSpeed: number | null
    avgPower: number | null
    avgHr: number | null
  } | null
}

/** Laps with stats → the shape the aligner wants. */
export function toActualLaps(laps: LapInput[]): ActualLap[] {
  const out: ActualLap[] = []
  laps.forEach((l, i) => {
    if (!l.stats) return
    const elapsed = l.stats.elapsedSec || l.end - l.start
    out.push({
      indexes: [i],
      start: l.start,
      end: l.end,
      elapsedSec: elapsed,
      movingSec: l.stats.movingSec ?? elapsed,
      distanceM: l.stats.distanceM,
      avgSpeed: l.stats.avgSpeed,
      avgPower: l.stats.avgPower,
      avgHr: l.stats.avgHr,
    })
  })
  return out
}

function wavg(a: number | null, wa: number, b: number | null, wb: number): number | null {
  if (a == null) return b
  if (b == null) return a
  return (a * wa + b * wb) / (wa + wb || 1)
}

export function mergeLaps(a: ActualLap, b: ActualLap): ActualLap {
  return {
    indexes: [...a.indexes, ...b.indexes],
    start: Math.min(a.start, b.start),
    end: Math.max(a.end, b.end),
    elapsedSec: a.elapsedSec + b.elapsedSec,
    movingSec: a.movingSec + b.movingSec,
    distanceM: a.distanceM != null || b.distanceM != null ? (a.distanceM ?? 0) + (b.distanceM ?? 0) : null,
    avgSpeed: wavg(a.avgSpeed, a.movingSec, b.avgSpeed, b.movingSec),
    avgPower: wavg(a.avgPower, a.movingSec, b.avgPower, b.movingSec),
    avgHr: wavg(a.avgHr, a.movingSec, b.avgHr, b.movingSec),
  }
}

/* ───────────────────────── cost model ───────────────────────── */

const MATCH_CAP = 1.2
const SKIP_STEP = 1.0
const SKIP_TINY_STEP = 0.3
const EXTRA_LAP = 0.9
const EXTRA_TINY_LAP = 0.1
const MERGE_PENALTY = 0.2
const MERGE3_PENALTY = 0.3
const OPEN_STEP_COST = 0.25
/** Hit tolerance beyond the band edges. */
const TOLERANCE = 0.03
/** A miss this far beyond tolerance scores 0. */
const SCORE_FALLOFF = 0.08

function isOpenEnded(s: ResolvedStep): boolean {
  return !!(s.step.until_lap_press || s.step.freeride)
}

/** Distance-defined steps are compared by distance, everything else by time. */
function lengthRatio(s: ResolvedStep, lap: ActualLap): number | null {
  if (s.step.distance !== undefined && s.step.duration === undefined && s.distance && lap.distanceM) {
    return lap.distanceM / s.distance
  }
  if (s.duration > 0 && lap.elapsedSec > 0) return lap.elapsedSec / s.duration
  return null
}

/**
 * How far a lap's intensity sits outside the step's band, as a log-ratio
 * (0 inside the band). Length alone can't place equal-length on/off reps
 * (30/30s): shifted by one step, every hard lap would pair with an easy step
 * at the same cost. Intensity breaks that tie. Small (a real miss of 10–20 %
 * costs 0.1–0.2, far below a skip), but a hard lap against an easy band
 * (~0.7) is dearer than skipping one step to get back in phase. Heart rate
 * lags short steps, so it counts half.
 */
const INTENSITY_WEIGHT = { power: 1, pace: 1, hr: 0.5 } as const
const INTENSITY_CAP = 1

function intensityCost(s: ResolvedStep, lap: ActualLap): number {
  const t = s.target
  if (!t) return 0
  const actual = actualFor(t.kind, lap)
  if (actual == null) return 0
  const lo = t.lo * (1 - TOLERANCE)
  const hi = t.hi * (1 + TOLERANCE)
  let off = 0
  if (lo > 0 && actual < lo) off = Math.log(lo / actual)
  else if (hi > 0 && actual > hi) off = Math.log(actual / hi)
  return (INTENSITY_WEIGHT[t.kind] ?? 0) * Math.min(INTENSITY_CAP, off)
}

function matchCost(s: ResolvedStep, lap: ActualLap): number {
  if (isOpenEnded(s)) return OPEN_STEP_COST
  const r = lengthRatio(s, lap)
  if (r == null || r <= 0) return MATCH_CAP
  return Math.min(MATCH_CAP, Math.abs(Math.log(r))) + intensityCost(s, lap)
}

/* ───────────────────────── judging one pair ───────────────────────── */

function actualFor(kind: TargetKind, lap: ActualLap): number | null {
  const v = kind === 'power' ? lap.avgPower : kind === 'hr' ? lap.avgHr : lap.avgSpeed
  return v != null && v > 0 ? v : null
}

export type Judgement = { verdict: Verdict; actual: number | null; deviationPct: number | null; score: number | null }

/**
 * Whether a step's target counts towards compliance. A heart-rate target on a
 * short step (a rep or the jog between reps) is only a guide: HR lags the
 * effort and stays high through short recoveries (`HR_TARGET_MIN_SEC`).
 */
export function isScored(step: ResolvedStep): boolean {
  const t = step.target
  if (!t) return false
  return t.kind !== 'hr' || step.duration >= HR_TARGET_MIN_SEC
}

/** Compare a lap with a step's target band. Exported for tests and the UI. */
export function judge(step: ResolvedStep, lap: ActualLap): Judgement {
  const t = step.target
  if (!t) return { verdict: 'none', actual: null, deviationPct: null, score: null }
  const actual = actualFor(t.kind, lap)
  if (actual == null || !isScored(step)) return { verdict: 'none', actual, deviationPct: null, score: null }
  const lo = t.lo * (1 - TOLERANCE)
  const hi = t.hi * (1 + TOLERANCE)
  let verdict: Verdict = 'hit'
  let deviation = 0
  if (actual < lo) {
    verdict = 'under'
    deviation = t.lo > 0 ? (actual - t.lo) / t.lo : 0
  } else if (actual > hi) {
    verdict = 'over'
    deviation = (actual - t.hi) / t.hi
  }
  const excess = verdict === 'hit' ? 0 : Math.max(0, Math.abs(deviation) - TOLERANCE)
  return {
    verdict,
    actual,
    deviationPct: Math.round(deviation * 1000) / 10,
    score: Math.max(0, 1 - excess / SCORE_FALLOFF),
  }
}

/* ───────────────────────── alignment ───────────────────────── */

type Op = 'match' | 'merge' | 'merge3' | 'skip' | 'extra'

export function alignWorkout(timeline: ResolvedStep[], laps: ActualLap[]): AlignResult {
  const n = timeline.length
  const m = laps.length
  const INF = Number.POSITIVE_INFINITY
  const cost: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(INF))
  const op: Op[][] = Array.from({ length: n + 1 }, () => new Array<Op>(m + 1).fill('match'))
  cost[0]![0] = 0

  const skipCost = (i: number) => (timeline[i]!.duration < 10 && !timeline[i]!.distance ? SKIP_TINY_STEP : SKIP_STEP)
  const extraCost = (j: number) => (laps[j]!.elapsedSec < 20 ? EXTRA_TINY_LAP : EXTRA_LAP)

  // Forward relaxation. Order of the four tries sets the tie-break (match first).
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const c = cost[i]![j]!
      if (c === INF) continue
      const relax = (ni: number, nj: number, add: number, o: Op) => {
        if (c + add < cost[ni]![nj]! - 1e-12) {
          cost[ni]![nj] = c + add
          op[ni]![nj] = o
        }
      }
      if (i < n && j < m) relax(i + 1, j + 1, matchCost(timeline[i]!, laps[j]!), 'match')
      if (i < n && j + 1 < m) relax(i + 1, j + 2, matchCost(timeline[i]!, mergeLaps(laps[j]!, laps[j + 1]!)) + MERGE_PENALTY, 'merge')
      if (i < n && j + 2 < m) {
        const three = mergeLaps(mergeLaps(laps[j]!, laps[j + 1]!), laps[j + 2]!)
        relax(i + 1, j + 3, matchCost(timeline[i]!, three) + MERGE3_PENALTY, 'merge3')
      }
      if (i < n) relax(i + 1, j, skipCost(i), 'skip')
      if (j < m) relax(i, j + 1, extraCost(j), 'extra')
    }
  }

  // Backtrack.
  const rev: AlignedPair[] = []
  let i = n
  let j = m
  while (i > 0 || j > 0) {
    const o = op[i]![j]!
    if (o === 'match') {
      const s = timeline[i - 1]!
      const lap = laps[j - 1]!
      rev.push(matched(i - 1, s, lap, false))
      i--
      j--
    } else if (o === 'merge') {
      const s = timeline[i - 1]!
      const lap = mergeLaps(laps[j - 2]!, laps[j - 1]!)
      rev.push(matched(i - 1, s, lap, true))
      i--
      j -= 2
    } else if (o === 'merge3') {
      const s = timeline[i - 1]!
      const lap = mergeLaps(mergeLaps(laps[j - 3]!, laps[j - 2]!), laps[j - 1]!)
      rev.push(matched(i - 1, s, lap, true))
      i--
      j -= 3
    } else if (o === 'skip') {
      rev.push({ kind: 'skipped', stepIndex: i - 1, step: timeline[i - 1]!, lap: null, verdict: 'none', actual: null, deviationPct: null, lengthDeltaPct: null, score: 0, merged: false })
      i--
    } else {
      rev.push({ kind: 'extra', stepIndex: null, step: null, lap: laps[j - 1]!, verdict: 'none', actual: null, deviationPct: null, lengthDeltaPct: null, score: null, merged: false })
      j--
    }
  }
  const pairs = rev.reverse()
  return finish(pairs, n, m)
}

function matched(stepIndex: number, step: ResolvedStep, lap: ActualLap, merged: boolean): AlignedPair {
  const j = judge(step, lap)
  const r = isOpenEnded(step) ? null : lengthRatio(step, lap)
  return {
    kind: 'matched',
    stepIndex,
    step,
    lap,
    verdict: j.verdict,
    actual: j.actual,
    deviationPct: j.deviationPct,
    lengthDeltaPct: r != null ? Math.round((r - 1) * 1000) / 10 : null,
    score: j.score,
    merged,
  }
}

function finish(pairs: AlignedPair[], n: number, m: number): AlignResult {
  const count = (k: PairKind) => pairs.filter((p) => p.kind === k).length
  const matchedPairs = pairs.filter((p) => p.kind === 'matched')
  const skipped = count('skipped')
  const extra = count('extra')
  const merged = matchedPairs.filter((p) => p.merged).length
  const targetedPairs = pairs.filter((p) => p.step && isScored(p.step) && (p.kind === 'skipped' || p.verdict !== 'none'))
  const hit = targetedPairs.filter((p) => p.verdict === 'hit').length
  const under = targetedPairs.filter((p) => p.verdict === 'under').length
  const over = targetedPairs.filter((p) => p.verdict === 'over').length
  let weight = 0
  let got = 0
  for (const p of targetedPairs) {
    const w = p.step!.duration || 1
    weight += w
    got += w * (p.score ?? 0)
  }

  const notes: string[] = []
  const clean = skipped === 0 && extra === 0 && merged === 0 && n === m
  const coverage = n ? matchedPairs.length / n : 0
  let quality: AlignResult['quality'] = clean ? 'exact' : coverage < 0.6 || m < 2 ? 'poor' : 'adjusted'
  if (m === 0) notes.push('No laps were recorded for this activity.')
  else if (quality === 'poor') {
    notes.push(
      m < 2
        ? 'Only one lap was recorded, so the workout did not run step by step on the watch. The comparison below is not meaningful.'
        : `Only ${matchedPairs.length} of ${n} planned steps lined up with a lap, so the workout probably did not run step by step on the watch.`,
    )
  }
  if (quality !== 'poor') {
    if (skipped) notes.push(`${skipped} planned step${skipped === 1 ? '' : 's'} had no matching lap (skipped).`)
    if (extra) notes.push(`${extra} lap${extra === 1 ? '' : 's'} had no planned step (manual lap press or a trailing lap).`)
    if (merged) notes.push(`${merged} step${merged === 1 ? '' : 's'} span${merged === 1 ? 's' : ''} several laps (joined).`)
  }
  if (!n) quality = 'poor'

  return {
    pairs,
    quality,
    notes,
    summary: {
      steps: n,
      laps: m,
      targeted: targetedPairs.length,
      hit,
      under,
      over,
      skipped,
      extra,
      merged,
      compliance: weight > 0 ? got / weight : null,
    },
  }
}
