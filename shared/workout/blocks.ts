import type { BlockTarget, SessionBlock, SessionStep } from '../schemas/plan'
import type { ResolvedStep, ResolvedWorkout } from './resolve'
import type { WorkoutStep } from './types'

/**
 * Convert a resolved text workout into the plan's `structure.blocks`, so the
 * week board, load charts, coach context and legacy timeline keep working
 * when a session is defined by text. The text stays the source of truth; the
 * blocks are a derived, lossy view. They respect `sessionTargetSchema`'s
 * limits: ≤ 40 blocks, ≤ 6 steps per repeat, ≤ 60 reps, ≤ 360 / 180 min.
 */

const MAX_BLOCKS = 40
const MAX_REP_STEPS = 6
const MAX_REPS = 60

const r2 = (n: number) => Math.round(n * 100) / 100
const clampMin = (sec: number, max: number) => Math.min(max, r2(sec / 60))

function label(text: string | undefined): string | undefined {
  if (!text) return undefined
  const first = text.split('\n').pop()!.trim()
  return first ? first.slice(0, 120) : undefined
}

function targetFor(first: ResolvedStep | undefined): BlockTarget | undefined {
  if (!first) return undefined
  const t: BlockTarget = {}
  const st = first.step
  const [primaryLabel, ...rest] = first.labels
  if (first.zone) t.zone = `Z${first.zone}`
  const byKind = (k: 'power' | 'hr' | 'pace') => {
    if (first.primary === k) return primaryLabel
    return rest.find((l) => (k === 'hr' ? / HR| LTHR|bpm/.test(l) : k === 'pace' ? /Pace|\/(km|mi|\d+[my])/.test(l) : / W|FTP|MMP|Sweet/.test(l)))
  }
  if (st.power) t.power = byKind('power')?.slice(0, 160)
  if (st.hr) t.heartRate = byKind('hr')?.slice(0, 160)
  if (st.pace) t.pace = byKind('pace')?.slice(0, 160)
  if (st.maxeffort) t.rpe = 10
  return Object.keys(t).length ? t : undefined
}

export function workoutToBlocks(resolved: ResolvedWorkout): SessionBlock[] {
  // First occurrence of each doc path in the timeline carries the resolved labels.
  const byPath = new Map<string, ResolvedStep>()
  for (const s of resolved.timeline) {
    const k = s.path.join('.')
    if (!byPath.has(k)) byPath.set(k, s)
  }

  const blocks: SessionBlock[] = []
  resolved.doc.steps.forEach((step: WorkoutStep, i) => {
    const dur = step.duration ?? 0
    if (step.steps) {
      const count = step.reps ?? 1
      const kids = step.steps
      if (kids.length <= MAX_REP_STEPS && count <= MAX_REPS && count >= 1) {
        const steps: SessionStep[] = kids.map((k, j) => ({
          label: label(k.text),
          durationMin: clampMin(k.duration ?? 0, 180),
          target: targetFor(byPath.get(`${i}.${j}`)),
        }))
        blocks.push({
          kind: 'set',
          label: label(step.text) ?? `${count}x`,
          durationMin: clampMin(dur, 360),
          reps: { count, steps },
        })
      } else {
        blocks.push({ kind: 'set', label: label(step.text) ?? `${count}x`, durationMin: clampMin(dur, 360) })
      }
      return
    }
    blocks.push({
      kind: step.warmup ? 'warmup' : step.cooldown ? 'cooldown' : 'main',
      label: label(step.text),
      durationMin: clampMin(dur, 360),
      target: targetFor(byPath.get(`${i}`)),
    })
  })

  if (blocks.length > MAX_BLOCKS) {
    const head = blocks.slice(0, MAX_BLOCKS - 1)
    const tail = blocks.slice(MAX_BLOCKS - 1)
    head.push({
      kind: 'main',
      label: `${tail.length} more steps`,
      durationMin: Math.min(360, r2(tail.reduce((a, b) => a + b.durationMin, 0))),
    })
    return head
  }
  return blocks
}
