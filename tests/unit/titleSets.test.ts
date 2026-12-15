import { describe, it, expect } from 'vitest'
import { BLANK_STEP, type SpecStep, type WorkoutSpec } from '~~/shared/workout/spec'
import { alignTitleReps, titleSets } from '~~/shared/workout/titleSets'

const step = (s: Partial<SpecStep>): SpecStep => ({ ...BLANK_STEP, ...s })
const repeat = (reps: number, work: Partial<SpecStep>, rest: Partial<SpecStep> = { seconds: 120 }) => ({
  kind: 'repeat' as const,
  label: null,
  reps,
  steps: [step(work), step(rest)],
})
const spec = (...main: WorkoutSpec['main']): WorkoutSpec => ({ warmup: [step({ seconds: 600 })], main, cooldown: [step({ seconds: 600 })] })

describe('titleSets', () => {
  it('reads time and distance sets in the usual spellings', () => {
    expect(titleSets('Bike quality: 3×8 min tempo', 'bike')).toMatchObject([{ reps: 3, seconds: 480 }])
    expect(titleSets("Sweet spot 2x20'", 'bike')).toMatchObject([{ reps: 2, seconds: 1200 }])
    expect(titleSets('Track 4×2 km @ 4:25–4:30', 'run')).toMatchObject([{ reps: 4, metres: 2000 }])
    expect(titleSets('Track 6×800 @ 3:50/km', 'run')).toMatchObject([{ reps: 6, metres: 800 }])
    expect(titleSets('CSS 12x100m', 'swim')).toMatchObject([{ reps: 12, metres: 100 }])
    expect(titleSets('Threshold 5×1k', 'run')).toMatchObject([{ reps: 5, metres: 1000 }])
    expect(titleSets('Tempo run: 3×8m', 'run')).toMatchObject([{ reps: 3, seconds: 480 }])
  })

  it('ignores counts without a size it can check', () => {
    expect(titleSets('VO2 30/15 3×13 @ 290–310 W', 'bike')).toEqual([])
    expect(titleSets('Long ride Z2', 'bike')).toEqual([])
  })
})

describe('alignTitleReps', () => {
  const tempo = spec(repeat(4, { seconds: 480, target: { unit: 'pct_ftp', low: 80, high: 88 } }, { seconds: 180 }))

  it('makes the title follow the workout', () => {
    const fix = alignTitleReps('Bike quality: 3×8 min tempo', 'Do the 3×8 min seated.', tempo, 'bike')
    expect(fix).toMatchObject({ title: 'Bike quality: 4×8 min tempo', description: 'Do the 4×8 min seated.' })
    expect(fix!.message).toMatch(/3×8 min" → "4×8 min/)
  })

  it('leaves a title that already agrees, or one it cannot match, alone', () => {
    expect(alignTitleReps('Bike quality: 4×8 min tempo', null, tempo, 'bike')).toBeNull()
    expect(alignTitleReps('Bike quality: 3×10 min tempo', null, tempo, 'bike')).toBeNull()
    expect(alignTitleReps('Long ride Z2', null, spec(step({ seconds: 3600 }) as never), 'bike')).toBeNull()
  })

  it('skips a size that matches more than one repeat', () => {
    const two = spec(repeat(2, { seconds: 480 }), repeat(3, { seconds: 480 }))
    expect(alignTitleReps('2×8 min + 3×8 min', null, two, 'bike')).toBeNull()
  })

  it('fixes distance sets', () => {
    const track = spec(repeat(5, { metres: 1000, target: { unit: 'pace', low: 270, high: 275 } }, { seconds: 90 }))
    expect(alignTitleReps('Track 4×1 km @ 4:30', null, track, 'run')?.title).toBe('Track 5×1 km @ 4:30')
  })
})
