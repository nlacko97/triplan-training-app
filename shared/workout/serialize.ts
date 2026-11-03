import { formatDurationToken, formatTarget } from './edit'
import { parseWorkout, type ParseOptions } from './parse'
import type { WorkoutDoc, WorkoutSport, WorkoutStep } from './types'

/**
 * WorkoutDoc → intervals.icu workout text: the inverse of `parseWorkout`.
 *
 * Anything that builds a workout as data (the AI week fill, coach edits)
 * serializes through here instead of writing text, so the text can't have
 * syntax mistakes. The guarantee is a test: for every case in the intervals
 * golden corpus, parse → serialize → parse gives back intervals' own doc.
 *
 * Choices that keep the output inside the grammar:
 * - Durations are written `1h2m30s` (no spaces, no bare trailing number).
 * - Distances keep their exact value: metres/km, else miles or yards when the
 *   value is a whole number of them, else decimal `mtr`.
 * - Keywords come right after the length (`ramp` is cue text before it).
 * - A cue that would itself parse as tokens is written as a prompt
 *   (`cue<!> 5m …`), which intervals keeps verbatim. "press lap" in a cue is
 *   hyphenated unless the step really ends on a lap press.
 * - A warmup/cooldown step at the top level gets a `Warmup`/`Cooldown` line
 *   above it; inside a repeat (where those lines don't work) it gets
 *   `intensity=warmup`.
 * - Every repeat ends with a blank line, and a blank line separates it from
 *   whatever comes before.
 */

export type SerializeOptions = Pick<ParseOptions, 'zoneCounts'> & { sport: WorkoutSport }

const r2 = (n: number) => Math.round(n * 100) / 100
const MILE = 1609.34
const YARD = 0.9144

function near(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.015
}

/** Metres → a distance token that parses back to the same metres. */
export function distanceToken(m: number): string {
  const d = r2(m)
  if (Number.isInteger(d)) return d >= 1000 && d % 100 === 0 ? `${d / 1000}km` : `${d}mtr`
  const mi = r2(d / MILE)
  if (near(r2(mi * MILE), d)) return `${mi}mi`
  const y = Math.round(d / YARD)
  if (near(r2(y * YARD), d)) return `${y}y`
  return `${d}mtr`
}

/** True when `cue` reads back as exactly this cue in front of a step. */
function plainCueOk(cue: string, sport: WorkoutSport): boolean {
  if (cue !== cue.trim() || !cue || /<!>|\n/.test(cue)) return false
  const { doc, diagnostics } = parseWorkout(`- ${cue} 1s`, { sport })
  const s = doc.steps[0]
  return !!s && !diagnostics.length && s.text === cue && s.duration === 1 && Object.keys(s).length === 2
}

function stepLine(step: WorkoutStep, opts: SerializeOptions, inRepeat: boolean): string {
  const parts: string[] = []
  const powerZones = opts.zoneCounts?.power ?? 7
  // "press lap" anywhere on the line would turn on until_lap_press.
  const text = step.until_lap_press ? (step.text ?? '') : (step.text ?? '').replace(/press(\s+)lap/gi, 'press-lap')
  let head = '- '
  if (text) head += plainCueOk(text, opts.sport) ? `${text} ` : `${text}<!> `
  if (step.distance !== undefined && step.distance > 0) parts.push(distanceToken(step.distance))
  else parts.push(formatDurationToken(step.duration ?? 0))
  if (step.ramp) parts.push('ramp')
  if (step.freeride) parts.push('freeride')
  if (step.maxeffort) parts.push('maxeffort')
  if (step.power) parts.push(formatTarget('power', step.power, powerZones))
  if (step.hr) parts.push(formatTarget('hr', step.hr))
  if (step.pace) parts.push(formatTarget('pace', step.pace))
  if (step.cadence) parts.push(formatTarget('cadence', step.cadence))
  const intensity = step.intensity ?? (inRepeat ? (step.warmup ? 'warmup' : step.cooldown ? 'cooldown' : undefined) : undefined)
  if (intensity) parts.push(`intensity=${intensity}`)
  if (step.until_lap_press) parts.push('press lap')
  return head + parts.join(' ')
}

const REPEAT_RX = /(?<![\w.])(\d+)x(?![\w])/

/**
 * Repeat header line(s): the folded note lines, then the header. A header that
 * already opens this repeat (first `Nx` is the rep count) is kept verbatim;
 * otherwise it becomes `label Nx`.
 */
function repeatHeader(step: WorkoutStep): string[] {
  const reps = step.reps ?? 1
  const lines = (step.text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  const last = lines.pop() ?? ''
  if (Number(REPEAT_RX.exec(last)?.[1]) === reps && !last.startsWith('#')) return [...lines, last]
  const label = last.replace(new RegExp(REPEAT_RX.source, 'g'), '').replace(/^#+/, '').replace(/\s+/g, ' ').trim()
  return [...lines, label ? `${label} ${reps}x` : `${reps}x`]
}

export function serializeWorkout(doc: WorkoutDoc, opts: SerializeOptions): string {
  const out: string[] = []
  const blank = () => {
    if (out.length && out[out.length - 1] !== '') out.push('')
  }
  for (const step of doc.steps) {
    if (step.steps) {
      if (!step.steps.length) continue
      blank()
      out.push(...repeatHeader(step))
      for (const kid of step.steps) out.push(stepLine(kid, opts, true))
      out.push('')
      continue
    }
    // `intensity=warmup` already flags the step; otherwise use the phase line.
    if (step.warmup && step.intensity !== 'warmup') out.push('Warmup')
    else if (step.cooldown && step.intensity !== 'cooldown') out.push('Cooldown')
    out.push(stepLine(step, opts, false))
  }
  while (out.length && out[out.length - 1] === '') out.pop()
  return out.join('\n')
}
