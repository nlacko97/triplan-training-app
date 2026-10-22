import type { TargetSpec, WorkoutStep } from './types'

/**
 * Structural diff between our parse and the `workout_doc` intervals.icu
 * returns for the same text. Estimates are skipped, so the comparison doesn't
 * depend on athlete settings:
 *  - `duration` of distance-based steps (intervals estimates it from pace)
 *  - repeat-level `duration` / `distance` aggregates
 *  - top-level doc stats (zoneTimes, NP, …), which aren't steps at all
 */

export type DocDiff = {
  /** `2` or `1.0` (repeat 1, inner step 0). */
  path: string
  field: string
  ours: unknown
  theirs: unknown
}

const FLAGS = ['ramp', 'freeride', 'maxeffort', 'until_lap_press', 'warmup', 'cooldown'] as const
const TARGETS = ['power', 'hr', 'pace', 'cadence'] as const

function sameNum(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 0.02
  return a === b
}

function normTarget(t: TargetSpec | undefined | null): Record<string, unknown> | null {
  if (!t) return null
  const out: Record<string, unknown> = { units: t.units }
  if (t.value !== undefined) out.value = t.value
  if (t.start !== undefined) out.start = t.start
  if (t.end !== undefined) out.end = t.end
  if (t.mmp_duration !== undefined) out.mmp_duration = t.mmp_duration
  return out
}

function sameTarget(a: TargetSpec | undefined, b: TargetSpec | undefined): boolean {
  const x = normTarget(a)
  const y = normTarget(b)
  if (!x || !y) return x === y
  const keys = new Set([...Object.keys(x), ...Object.keys(y)])
  for (const k of keys) if (!sameNum(x[k], y[k])) return false
  return true
}

function diffStep(ours: WorkoutStep, theirs: WorkoutStep, path: string, out: DocDiff[]): void {
  const push = (field: string, a: unknown, b: unknown) => out.push({ path, field, ours: a, theirs: b })

  if ((ours.reps ?? null) !== (theirs.reps ?? null)) push('reps', ours.reps, theirs.reps)
  if ((ours.text ?? '') !== (theirs.text ?? '')) push('text', ours.text, theirs.text)
  if (!sameNum(ours.distance ?? 0, theirs.distance ?? 0) && !ours.steps) {
    push('distance', ours.distance, theirs.distance)
  }
  const distanceStep = (ours.distance ?? 0) > 0 || (theirs.distance ?? 0) > 0
  if (!ours.steps && !distanceStep && !sameNum(ours.duration, theirs.duration)) {
    push('duration', ours.duration, theirs.duration)
  }
  for (const t of TARGETS) {
    if (!sameTarget(ours[t], theirs[t])) push(t, normTarget(ours[t]), normTarget(theirs[t]))
  }
  for (const f of FLAGS) {
    if (!!ours[f] !== !!theirs[f]) push(f, !!ours[f], !!theirs[f])
  }
  if ((ours.intensity ?? null) !== (theirs.intensity ?? null)) push('intensity', ours.intensity, theirs.intensity)

  if (ours.steps || theirs.steps) diffSteps(ours.steps ?? [], theirs.steps ?? [], `${path}.`, out)
}

function diffSteps(ours: WorkoutStep[], theirs: WorkoutStep[], prefix: string, out: DocDiff[]): void {
  const n = Math.max(ours.length, theirs.length)
  for (let i = 0; i < n; i++) {
    const a = ours[i]
    const b = theirs[i]
    const path = `${prefix}${i}`
    if (!a || !b) {
      out.push({ path, field: 'step', ours: a ?? null, theirs: b ?? null })
      continue
    }
    diffStep(a, b, path, out)
  }
}

export function compareDocs(
  ours: { steps: WorkoutStep[] },
  theirs: { steps?: WorkoutStep[] | null } | null | undefined,
): DocDiff[] {
  const out: DocDiff[] = []
  diffSteps(ours.steps, theirs?.steps ?? [], '', out)
  return out
}
