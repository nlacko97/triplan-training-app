import { z } from 'zod/v4'
import type { TargetSpec, WorkoutDoc, WorkoutSport, WorkoutStep } from './types'

/**
 * Workout spec: the structured form an AI (or any program) fills in instead of
 * writing intervals.icu text. It is deliberately smaller than the grammar:
 * warmup / main / cooldown, steps and one level of repeats, one target per
 * step (+ cadence on the bike), units that are safe for each sport. Every
 * field is required and nullable, so the same schema works as an OpenAI
 * strict response format and as a Claude tool input.
 *
 * spec → `specToDoc` → `serializeWorkout` → text. `checkWorkout` (./check)
 * validates and auto-fixes a spec against the athlete before that.
 */

export const SPEC_TARGET_UNITS = [
  'pct_ftp',
  'watts',
  'power_zone',
  'pct_lthr',
  'pct_max_hr',
  'hr_zone',
  'pct_threshold_pace',
  'pace',
  'pace_zone',
] as const
export type SpecTargetUnit = (typeof SPEC_TARGET_UNITS)[number]

const targetSchema = z
  .strictObject({
    unit: z
      .enum(SPEC_TARGET_UNITS)
      .describe(
        'pct_ftp / watts / power_zone: bike only. pct_lthr / pct_max_hr / hr_zone: bike or run (never swim). ' +
          'pct_threshold_pace: % of threshold SPEED (100 = threshold, 85 = slower), run or swim. ' +
          'pace: seconds per km (run) or per 100 m (swim). pace_zone: run.',
      ),
    low: z.number().describe('Single value, or the low end of a range. Zones are 1-based (Z2 = 2).'),
    high: z.number().nullable().describe('High end of a range, or null for a single value.'),
  })
  .describe('One intensity target.')

const stepSchema = z.strictObject({
  cue: z.string().nullable().describe('Short label shown on the watch ("Hard", "Jog", "Kick", "Pull"). No numbers.'),
  seconds: z.number().nullable().describe('Step length in seconds. Exactly one of seconds / metres.'),
  metres: z.number().nullable().describe('Step length in metres (swims and track reps). Exactly one of seconds / metres.'),
  target: targetSchema
    .nullable()
    .describe(
      'Null only for rests and by-feel steps. Heart rate only on steps of 5 min or more: it lags short reps and stays high in short recoveries, so run recoveries go by pace (pace_zone 1–2 for a jog, a set pace for a float).',
    ),
  cadence_rpm: z
    .strictObject({ low: z.number(), high: z.number().nullable() })
    .nullable()
    .describe('Bike cadence target, or null.'),
  ramp: z.boolean().describe('Bike only: ramp from target low to high (Garmin shows it as one flat band).'),
  max_effort: z.boolean().describe('All-out step (sprints).'),
  lap_button: z.boolean().describe('Step ends on a lap press instead of time/distance.'),
  rest: z
    .boolean()
    .describe('Standing rest (wall rest, standing still), not a jog or easy spin. Swim rests must set this or Garmin counts them as swimming.'),
})

const stepItemSchema = stepSchema.extend({ kind: z.literal('step') })
const repeatItemSchema = z.strictObject({
  kind: z.literal('repeat'),
  label: z.string().nullable().describe('Set name, e.g. "Main set". No numbers.'),
  reps: z.number().describe('Repetitions (2–50).'),
  steps: z.array(stepSchema).describe('The steps of one repetition, usually work then recovery.'),
})

export const workoutSpecSchema = z.strictObject({
  warmup: z.array(stepSchema),
  main: z.array(z.discriminatedUnion('kind', [stepItemSchema, repeatItemSchema])),
  cooldown: z.array(stepSchema),
})

/**
 * The same spec for tool inputs (Claude / MCP): every nullable field may be
 * left out (null), flags default to false and sections to []. Parses to a
 * complete WorkoutSpec, so a compacted spec from a read tool can be edited and
 * sent straight back.
 */
const lenientStep = z.object({
  cue: z.string().nullable().default(null).describe(stepSchema.shape.cue.description ?? ''),
  seconds: z.number().nullable().default(null).describe(stepSchema.shape.seconds.description ?? ''),
  metres: z.number().nullable().default(null).describe(stepSchema.shape.metres.description ?? ''),
  target: z
    .object({ unit: targetSchema.shape.unit, low: targetSchema.shape.low, high: z.number().nullable().default(null) })
    .nullable()
    .default(null)
    .describe(stepSchema.shape.target.description ?? ''),
  cadence_rpm: z.object({ low: z.number(), high: z.number().nullable().default(null) }).nullable().default(null),
  ramp: z.boolean().default(false).describe(stepSchema.shape.ramp.description ?? ''),
  max_effort: z.boolean().default(false),
  lap_button: z.boolean().default(false),
  rest: z.boolean().default(false).describe(stepSchema.shape.rest.description ?? ''),
})
export const workoutSpecInputSchema = z.object({
  warmup: z.array(lenientStep).default([]),
  main: z.array(
    z.discriminatedUnion('kind', [
      lenientStep.extend({ kind: z.literal('step') }),
      z.object({
        kind: z.literal('repeat'),
        label: z.string().nullable().default(null),
        reps: z.number(),
        steps: z.array(lenientStep),
      }),
    ]),
  ),
  cooldown: z.array(lenientStep).default([]),
})

export type SpecTarget = z.infer<typeof targetSchema>
export type SpecStep = z.infer<typeof stepSchema>
export type SpecRepeat = z.infer<typeof repeatItemSchema>
export type SpecMainItem = z.infer<typeof stepItemSchema> | SpecRepeat
export type WorkoutSpec = z.infer<typeof workoutSpecSchema>

/** A step with every flag off; spread over it to build steps in code. */
export const BLANK_STEP: SpecStep = {
  cue: null,
  seconds: null,
  metres: null,
  target: null,
  cadence_rpm: null,
  ramp: false,
  max_effort: false,
  lap_button: false,
  rest: false,
}

/* ───────────────────────── spec → doc ───────────────────────── */

function range<U extends string>(units: U, low: number, high: number | null): TargetSpec<U> {
  return high === null || high === low ? { units, value: low } : { units, start: low, end: high }
}

function applyTarget(step: WorkoutStep, t: SpecTarget, sport: WorkoutSport): void {
  switch (t.unit) {
    case 'pct_ftp':
      step.power = range('%ftp', t.low, t.high)
      return
    case 'watts':
      step.power = range('w', t.low, t.high)
      return
    case 'power_zone':
      step.power = range('power_zone', t.low, t.high)
      return
    case 'pct_lthr':
      step.hr = range('%lthr', t.low, t.high)
      return
    case 'pct_max_hr':
      step.hr = range('%hr', t.low, t.high)
      return
    case 'hr_zone':
      step.hr = range('hr_zone', t.low, t.high)
      return
    case 'pct_threshold_pace':
      step.pace = range('%pace', t.low, t.high)
      return
    case 'pace':
      step.pace = range(sport === 'swim' ? 'secs/100m' : 'secs/km', t.low, t.high)
      return
    case 'pace_zone':
      step.pace = range('pace_zone', t.low, t.high)
  }
}

function stepToDoc(s: SpecStep, sport: WorkoutSport): WorkoutStep {
  const step: WorkoutStep = {}
  if (s.cue?.trim()) step.text = s.cue.trim()
  if (s.metres !== null && s.metres > 0) step.distance = s.metres
  else step.duration = s.seconds ?? 0
  if (s.target) applyTarget(step, s.target, sport)
  if (s.cadence_rpm) step.cadence = range('rpm', s.cadence_rpm.low, s.cadence_rpm.high)
  if (s.ramp) step.ramp = true
  if (s.max_effort) step.maxeffort = true
  if (s.lap_button) step.until_lap_press = true
  // Only intensity=rest becomes a Garmin rest step (`- 20s rest` is a 20 s swim).
  if (s.rest) step.intensity = 'rest'
  return step
}

export function specToDoc(spec: WorkoutSpec, sport: WorkoutSport): WorkoutDoc {
  const steps: WorkoutStep[] = []
  for (const s of spec.warmup) steps.push({ ...stepToDoc(s, sport), warmup: true })
  for (const item of spec.main) {
    if (item.kind === 'repeat') {
      const rep: WorkoutStep = { reps: item.reps, steps: item.steps.map((s) => stepToDoc(s, sport)) }
      if (item.label?.trim()) rep.text = item.label.trim()
      steps.push(rep)
    } else {
      steps.push(stepToDoc(item, sport))
    }
  }
  for (const s of spec.cooldown) steps.push({ ...stepToDoc(s, sport), cooldown: true })
  return { steps }
}

/* ───────────────────────── doc → spec ───────────────────────── */

export type DocToSpecResult = {
  spec: WorkoutSpec
  /** What the spec can't hold and was dropped (e.g. "%MMP target on step 3"). */
  lost: string[]
}

const NUM = (v: number | string | undefined): number | null => (typeof v === 'number' ? v : null)

function fromTarget(
  kind: 'power' | 'hr' | 'pace',
  t: TargetSpec,
  sport: WorkoutSport,
  zoneCount: number,
): SpecTarget | null {
  const lo = NUM(t.value ?? t.start)
  const hi = t.value !== undefined ? null : NUM(t.end)
  if (lo === null) return null
  const unit = ((): SpecTargetUnit | null => {
    if (kind === 'power') {
      if (t.units === '%ftp') return 'pct_ftp'
      if (t.units === 'w') return 'watts'
      // Sweet spot is encoded as the last zone + 2; the spec has no SS.
      if (t.units === 'power_zone' && lo <= zoneCount && (hi ?? lo) <= zoneCount) return 'power_zone'
      return null
    }
    if (kind === 'hr') {
      return t.units === '%lthr' ? 'pct_lthr' : t.units === '%hr' ? 'pct_max_hr' : t.units === 'hr_zone' ? 'hr_zone' : null
    }
    if (t.units === '%pace') return 'pct_threshold_pace'
    if (t.units === 'pace_zone') return 'pace_zone'
    if (t.units === (sport === 'swim' ? 'secs/100m' : 'secs/km') || t.units === 'secs') return 'pace'
    return null
  })()
  return unit ? { unit, low: lo, high: hi } : null
}

/**
 * Parsed doc → spec, for editing an existing workout through the spec. Lossy
 * for what the spec leaves out: a second target on a step, %MMP / custom
 * zones / sweet spot, freeride, intensity tags, folded note lines.
 */
export function docToSpec(
  doc: WorkoutDoc,
  sport: WorkoutSport,
  zoneCounts: { power?: number } = {},
): DocToSpecResult {
  const lost: string[] = []
  const toStep = (s: WorkoutStep, where: string): SpecStep => {
    const out: SpecStep = {
      ...BLANK_STEP,
      cue: s.text?.trim() || null,
      seconds: s.distance ? null : (s.duration ?? 0),
      metres: s.distance ? s.distance : null,
      ramp: !!s.ramp,
      max_effort: !!s.maxeffort,
      lap_button: !!s.until_lap_press,
      rest: s.intensity === 'rest',
    }
    const primary = sport === 'bike' ? (['power', 'hr', 'pace'] as const) : (['pace', 'hr', 'power'] as const)
    for (const k of primary) {
      const t = s[k]
      if (!t) continue
      if (out.target) {
        lost.push(`second target (${k}) on ${where}`)
        continue
      }
      out.target = fromTarget(k, t, sport, zoneCounts.power ?? 7)
      if (!out.target) lost.push(`${k} target "${t.units}" on ${where}`)
    }
    if (s.cadence) {
      const lo = NUM(s.cadence.value ?? s.cadence.start)
      if (lo !== null) out.cadence_rpm = { low: lo, high: s.cadence.value !== undefined ? null : NUM(s.cadence.end) }
    }
    if (s.freeride) lost.push(`freeride on ${where}`)
    if (s.intensity && !['warmup', 'cooldown', 'rest'].includes(s.intensity)) lost.push(`intensity=${s.intensity} on ${where}`)
    return out
  }

  const steps = doc.steps
  let a = 0
  while (a < steps.length && !steps[a]!.steps && steps[a]!.warmup) a++
  let b = steps.length
  while (b > a && !steps[b - 1]!.steps && steps[b - 1]!.cooldown) b--

  const spec: WorkoutSpec = {
    warmup: steps.slice(0, a).map((s, i) => toStep(s, `warmup step ${i + 1}`)),
    main: steps.slice(a, b).map((s, i): SpecMainItem => {
      const where = `main item ${i + 1}`
      if (s.steps) {
        const lines = (s.text ?? '').split('\n')
        const label = lines[lines.length - 1]!.replace(/(?<![\w.])\d+x(?![\w])/g, '').replace(/\s+/g, ' ').trim()
        if (lines.length > 1) lost.push(`note lines above ${where}`)
        return {
          kind: 'repeat',
          label: label || null,
          reps: s.reps ?? 1,
          steps: s.steps.map((k, j) => toStep(k, `${where}, step ${j + 1}`)),
        }
      }
      if (s.warmup || s.cooldown) lost.push(`${s.warmup ? 'warmup' : 'cooldown'} flag on ${where}`)
      return { kind: 'step', ...toStep(s, where) }
    }),
    cooldown: steps.slice(b).map((s, i) => toStep(s, `cooldown step ${i + 1}`)),
  }
  return { spec, lost }
}
