import { describe, expect, it } from 'vitest'
import {
  loadRatio,
  ratioAdvice,
  ratioChange,
  ratioFlag,
  ratioSentence,
  ratioZone,
  RATIO_ZONE_LABEL,
  weeklyLoads,
} from '../../shared/loadRatio'

describe('loadRatio', () => {
  it('is ATL ÷ CTL rounded to 2 decimals', () => {
    expect(loadRatio(80.5, 83.5)).toBe(0.96)
    expect(loadRatio(113.9, 89.2)).toBe(1.28)
  })
  it('is null without both numbers or with a tiny CTL', () => {
    expect(loadRatio(null, 80)).toBeNull()
    expect(loadRatio(60, undefined)).toBeNull()
    expect(loadRatio(30, 5)).toBeNull()
    expect(loadRatio(Number.NaN, 80)).toBeNull()
  })
})

describe('ratioZone', () => {
  it('uses the 0.8 / 1.3 / 1.5 cut-offs (upper edges inclusive for usual and jump)', () => {
    expect(ratioZone(0.79)).toBe('lighter')
    expect(ratioZone(0.8)).toBe('usual')
    expect(ratioZone(1.3)).toBe('usual')
    expect(ratioZone(1.31)).toBe('jump')
    expect(ratioZone(1.5)).toBe('jump')
    expect(ratioZone(1.51)).toBe('big_jump')
    expect(ratioZone(null)).toBe('unknown')
  })
  it('never uses risk wording in any label, sentence or flag', () => {
    const text = [
      ...Object.values(RATIO_ZONE_LABEL),
      ...(['lighter', 'usual', 'jump', 'big_jump', 'unknown'] as const).map(ratioAdvice),
      ...[0.5, 1, 1.4, 1.8].map((r) => ratioSentence(r)),
      ...[0.5, 1, 1.4, 1.8].map(ratioFlag),
    ].join(' ')
    expect(text).not.toMatch(/risk|injur|danger|sweet spot|too much/i)
  })
})

describe('weekly units and wording', () => {
  it('turns ATL and CTL into week-sized loads', () => {
    expect(weeklyLoads(80.5, 83.5)).toEqual({ weekPace: 564, usualWeek: 585 })
  })
  it('describes the size of the change', () => {
    expect(ratioChange(1.12)).toBe('12% more than')
    expect(ratioChange(0.88)).toBe('12% less than')
    expect(ratioChange(1.01)).toBe('about the same as')
    expect(ratioSentence(0.99)).toMatch(/^Your recent weekly pace is about the same as your usual week\./)
    expect(ratioSentence(0.96)).toMatch(/4% less than your usual week/)
    expect(ratioSentence(null)).toBe('Not enough recent training to judge yet.')
  })
  it('names the zone in the coach flag', () => {
    expect(ratioFlag(0.96)).toBe('usual (0.8-1.3)')
    expect(ratioFlag(1.4)).toBe('big jump (1.3-1.5)')
    expect(ratioFlag(0.5)).toBe('lighter than usual (below 0.8)')
    expect(ratioFlag(1.8)).toBe('very big jump (above 1.5)')
  })
})
