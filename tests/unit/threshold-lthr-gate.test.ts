import { describe, expect, it } from 'vitest'
import { lthrGateMaxHr } from '../../server/services/thresholds/estimators'
import type { WorkoutLite } from '../../server/services/thresholds/types'

const w = (sportType: string, maxHr: number | null): WorkoutLite => ({
  externalId: `x${maxHr}`,
  workoutDate: '2026-10-01',
  sportType,
  rawType: null,
  title: '',
  durationSec: 3600,
  avgHr: 140,
  maxHr,
  estimatedFtp: null,
  isTrainer: null,
  isRace: null,
  poolLength: null,
})

describe('lthrGateMaxHr', () => {
  const workouts = [w('run', 188), w('bike', 181), w('run', 231), w('swim', 199), w('run', 150)]

  it('prefers stored max HR, then the hint', () => {
    expect(lthrGateMaxHr({ stored: { maxHr: 192 }, workouts, maxHrHint: 185 })).toBe(192)
    expect(lthrGateMaxHr({ stored: {}, workouts, maxHrHint: 185 })).toBe(185)
  })

  it('falls back to the second-highest plausible run/bike max HR', () => {
    // 231 is a spike (ignored), swims don't count, 188 alone would be one session.
    expect(lthrGateMaxHr({ stored: {}, workouts })).toBe(181)
    expect(lthrGateMaxHr({ stored: {}, workouts: [w('run', 188)] })).toBeNull()
  })
})
