import { describe, expect, it } from 'vitest'
import { formatPace, formatSwimPacePer100m } from '../../app/composables/useFormat'
import { formatPaceSeconds } from '../../shared/schemas/zones'
import { findCurrentPlanWeek, isPlanFinished } from '../../app/utils/plan-week'

describe('pace formatting', () => {
  it('never renders :60 seconds', () => {
    expect(formatPace(119.6)).toBe('2:00')
    expect(formatPaceSeconds(299.7)).toBe('5:00')
  })
  it('renders swim pace per 100 m, not per km', () => {
    // 3.75 km in 68 min ≈ 0.919 m/s ≈ 1:49 /100m
    expect(formatSwimPacePer100m(3750 / (68 * 60))).toBe('1:49')
  })
})

describe('current plan week', () => {
  const weeks = [
    { weekNumber: 1, weekStartDate: '2026-08-17' },
    { weekNumber: 2, weekStartDate: '2026-08-24' },
  ]
  it('finds the week containing today', () => {
    expect(findCurrentPlanWeek(weeks, '2026-08-26')?.weekNumber).toBe(2)
    expect(isPlanFinished(weeks, '2026-08-30')).toBe(false)
  })
  it('returns null once the final week is over', () => {
    expect(findCurrentPlanWeek(weeks, '2026-08-31')).toBeNull()
    expect(isPlanFinished(weeks, '2026-10-09')).toBe(true)
  })
  it('returns null before the plan starts', () => {
    expect(findCurrentPlanWeek(weeks, '2026-08-01')).toBeNull()
    expect(isPlanFinished(weeks, '2026-08-01')).toBe(false)
  })
})
