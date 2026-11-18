import { describe, it, expect } from 'vitest'
import { poolLengthOf, poolLengthToken, usualPoolLength, withPoolLength } from '~~/shared/workout/pool'
import { parseWorkout } from '~~/shared/workout/parse'
import { buildIntervalsEvent, eventContentHash } from '~~/server/services/sync/workoutPush'

const SET = 'CSS 100s 20x\n- 100mtr 1:52-1:54/100m Pace\n- 16s intensity=rest'

describe('pool length line', () => {
  it('reads the forms intervals accepts', () => {
    expect(poolLengthOf('pool length: 50m\n\n- 100mtr Z2 Pace')).toBe('50m')
    expect(poolLengthOf('Pool Length: 25y')).toBe('25y')
    expect(poolLengthOf('- 100mtr Z2 Pace\n\npool length: 50mtr')).toBe('50mtr')
    expect(poolLengthOf('- 100mtr Z2 Pace')).toBeNull()
    expect(poolLengthOf('- pool length: 50m')).toBeNull()
  })

  it('names metre and yard pools', () => {
    expect(poolLengthToken(50)).toBe('50m')
    expect(poolLengthToken(25)).toBe('25m')
    expect(poolLengthToken(33.33)).toBe('33.33m')
    expect(poolLengthToken(22.86)).toBe('25y')
    expect(poolLengthToken(0)).toBeNull()
    expect(poolLengthToken(400)).toBeNull()
  })

  it('picks the usual pool, ties to the newest', () => {
    expect(usualPoolLength([50, 50, 25, 50])).toBe(50)
    expect(usualPoolLength([25, 50, 50, 25])).toBe(25)
    expect(usualPoolLength([null, undefined, 0])).toBeNull()
    expect(usualPoolLength([])).toBeNull()
  })

  it('prepends the line once, behind a blank line, and keeps the athlete’s own', () => {
    expect(withPoolLength(SET, 50)).toBe(`pool length: 50m\n\n${SET}`)
    expect(withPoolLength(`pool length: 25m\n\n${SET}`, 50)).toBe(`pool length: 25m\n\n${SET}`)
    expect(withPoolLength(SET, null)).toBe(SET)
  })

  it('parses as an option, not a step, and leaves the repeat alone', () => {
    const plain = parseWorkout(SET, { sport: 'swim' })
    const pooled = parseWorkout(withPoolLength(SET, 50), { sport: 'swim' })
    expect(pooled.doc.options).toEqual({ pool_length: '50m' })
    expect(pooled.doc.steps).toEqual(plain.doc.steps)
    expect(pooled.diagnostics).toEqual(plain.diagnostics)
    expect(plain.doc.options).toBeUndefined()
  })

  it('does not change the push content hash (added at send time)', () => {
    const session = {
      type: 'swim' as const,
      title: 'Swim',
      description: null,
      durationMin: null,
      target: { workoutText: SET },
      scheduledDate: '2026-11-19',
    }
    const event = buildIntervalsEvent(session, { externalId: 'x' })
    expect(event.description).toBe(SET)
    expect(eventContentHash(event)).toBe(eventContentHash(buildIntervalsEvent(session, { externalId: 'x' })))
  })
})
