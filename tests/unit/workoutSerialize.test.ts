import { describe, it, expect } from 'vitest'
import corpus from './fixtures/intervals-parse.json'
import { parseWorkout } from '~~/shared/workout/parse'
import { compareDocs } from '~~/shared/workout/compare'
import { distanceToken, serializeWorkout } from '~~/shared/workout/serialize'
import type { WorkoutSport, WorkoutStep } from '~~/shared/workout/types'

/**
 * The serializer's guarantee: text it writes is read by intervals.icu exactly
 * as the doc it was given. Proven against the golden corpus (intervals' own
 * parse of each description): parse → serialize → parse must give back
 * intervals' doc, with no errors in the written text.
 */

type Case = { type: 'Run' | 'Ride' | 'Swim'; description: string; steps: WorkoutStep[] }
const cases = (corpus as { cases: Case[] }).cases
const sportOf = (c: Case): WorkoutSport => (c.type === 'Run' ? 'run' : c.type === 'Swim' ? 'swim' : 'bike')
// Same known divergence as workoutText.test.ts (indented bullets reorder in intervals).
const KNOWN_DIVERGENT = new Set(['10m 50%\n* 5m 60%\n-5m 70%\n -  5m 80%\n+ 5m 90%'])

describe('serializeWorkout round-trips the intervals corpus', () => {
  for (const c of cases) {
    if (KNOWN_DIVERGENT.has(c.description)) continue
    it(`${c.type}: ${JSON.stringify(c.description).slice(0, 80)}`, () => {
      const sport = sportOf(c)
      const ours = parseWorkout(c.description, { sport }).doc
      const text = serializeWorkout(ours, { sport })
      const again = parseWorkout(text, { sport })
      expect(compareDocs(again.doc, { steps: c.steps }), text).toEqual([])
      expect(again.diagnostics.filter((d) => d.severity === 'error'), text).toEqual([])
    })
  }
})

describe('serializeWorkout output', () => {
  it('writes a readable run session', () => {
    const doc = parseWorkout(
      'Warmup\n- 15m Z1-Z2 HR\n\nMain set 5x\n- Hard 3m 95-100% Pace\n- Jog 2m Z1 HR\n\nCooldown\n- 10m Z1 HR',
      { sport: 'run' },
    ).doc
    expect(serializeWorkout(doc, { sport: 'run' })).toBe(
      'Warmup\n- 15m Z1-Z2 HR\n\nMain set 5x\n- Hard 3m 95-100% Pace\n- Jog 2m Z1 HR\n\nCooldown\n- 10m Z1 HR',
    )
  })

  it('writes swim distances and pace per 100 m', () => {
    const doc = parseWorkout('10x\n- 100mtr 1:52/100m Pace\n- 15s\n\n- 1.5km 85% Pace', { sport: 'swim' }).doc
    expect(serializeWorkout(doc, { sport: 'swim' })).toBe('10x\n- 100mtr 1:52/100m Pace\n- 15s\n\n- 1.5km 85% Pace')
  })

  it('flags warmup inside a repeat with intensity=warmup', () => {
    const doc = { steps: [{ reps: 2, steps: [{ duration: 60, warmup: true as const }, { duration: 30 }] }] }
    const text = serializeWorkout(doc, { sport: 'bike' })
    expect(text).toBe('2x\n- 1m intensity=warmup\n- 30s')
    expect(parseWorkout(text, { sport: 'bike' }).doc.steps[0]!.steps![0]!.warmup).toBe(true)
  })

  it('protects cues that would parse as tokens', () => {
    const doc = { steps: [{ text: 'Fast 400s', duration: 60 }, { text: 'Easy', duration: 60 }] }
    const text = serializeWorkout(doc, { sport: 'run' })
    expect(text).toBe('- Fast 400s<!> 1m\n- Easy 1m')
    expect(parseWorkout(text, { sport: 'run' }).doc.steps.map((s) => s.text)).toEqual(['Fast 400s', 'Easy'])
  })

  it('keeps exact distances', () => {
    expect(distanceToken(400)).toBe('400mtr')
    expect(distanceToken(1500)).toBe('1.5km')
    expect(distanceToken(91.44)).toBe('100y')
    expect(distanceToken(7242.03)).toBe('4.5mi')
    expect(distanceToken(1609.34)).toBe('1mi')
  })
})
