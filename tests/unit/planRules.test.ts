import { describe, it, expect } from 'vitest'
import {
  addDaysIso,
  checkWeekLoad,
  classifyIntensity,
  dailyLoads,
  detectStackingFromDates,
  durationCapViolation,
  evaluateMove,
  isHighIntensity,
  isLongSession,
  isoDayOfWeek,
  projectFitness,
  sessionLoad,
  type RuleSession,
} from '~~/shared/planRules'

/**
 * Shared plan rules — the same functions back the week-board live preview,
 * the move endpoint and the coach policy engine.
 */

// 2026-05-11 is a Monday.
const MON = '2026-05-11'
const day = (n: number) => addDaysIso(MON, n - 1)

function s(id: number, overrides: Partial<RuleSession> = {}): RuleSession {
  return {
    id,
    type: 'bike',
    title: 'Endurance ride',
    description: null,
    durationMin: 60,
    target: {},
    scheduledDate: day(1),
    ...overrides,
  }
}

const hardRun = (id: number, d: number) =>
  s(id, { type: 'run', title: 'Threshold intervals', durationMin: 60, scheduledDate: day(d) })

describe('classification', () => {
  it('detects high intensity from title, description and target', () => {
    expect(isHighIntensity(s(1, { title: 'VO2 max repeats' }))).toBe(true)
    expect(isHighIntensity(s(1, { title: 'Bike', target: { zone: 'Z4 threshold' } }))).toBe(true)
    expect(isHighIntensity(s(1, { title: 'Easy spin' }))).toBe(false)
    expect(isHighIntensity(s(1, { type: 'test', title: 'FTP test hard' }))).toBe(false)
    expect(isHighIntensity(s(1, { type: 'rest', title: 'hard rest' }))).toBe(false)
  })

  it('classifies intensity tiers consistently with isHighIntensity', () => {
    expect(classifyIntensity(s(1, { title: 'Tempo ride' }))).toBe('hard')
    expect(classifyIntensity(s(1, { title: 'Sweet spot 3x15' }))).toBe('moderate')
    expect(classifyIntensity(s(1, { title: 'Recovery spin' }))).toBe('easy')
    expect(classifyIntensity(s(1, { type: 'rest', title: 'Rest' }))).toBe('rest')
  })

  it('recognises long sessions by tag or duration', () => {
    expect(isLongSession(s(1, { type: 'run', title: 'Long run', durationMin: 90 }))).toBe('run')
    expect(isLongSession(s(1, { type: 'run', title: 'Easy run', durationMin: 40 }))).toBeNull()
    expect(isLongSession(s(1, { type: 'bike', title: 'Ride', durationMin: 180 }))).toBe('bike')
    expect(isLongSession(s(1, { type: 'bike', title: 'Endurance ride', durationMin: 60 }))).toBeNull()
  })
})

describe('load + fitness projection', () => {
  it('weights load by intensity', () => {
    const easy = sessionLoad(s(1, { title: 'Easy', durationMin: 60 }))
    const hard = sessionLoad(s(2, { title: 'Threshold', durationMin: 60 }))
    expect(easy).toBe(42)
    expect(hard).toBe(81)
    expect(sessionLoad(s(3, { type: 'rest', durationMin: 30 }))).toBe(0)
  })

  it('aggregates daily loads over 7 days', () => {
    const loads = dailyLoads([s(1, { scheduledDate: day(2) }), hardRun(2, 2), s(3, { scheduledDate: day(9) })], MON)
    expect(loads).toHaveLength(7)
    expect(loads[1]).toMatchObject({ date: day(2), minutes: 120, hard: 1 })
    expect(loads[0]?.minutes).toBe(0)
  })

  it('projects an EWMA with morning TSB from the seed', () => {
    const out = projectFitness(
      [
        { date: day(1), load: 100 },
        { date: day(2), load: 0 },
      ],
      { ctl: 50, atl: 60 },
    )
    expect(out[0]?.tsb).toBe(-10)
    expect(out[0]?.ctl).toBeCloseTo(51.2, 1)
    expect(out[0]?.atl).toBeCloseTo(65.7, 1)
    expect(out[1]?.tsb).toBeCloseTo(51.2 - 65.7, 0)
  })

  it('defaults the seed to zero', () => {
    expect(projectFitness([{ date: day(1), load: 70 }])[0]).toMatchObject({ tsb: 0, ctl: 1.7, atl: 10 })
  })
})

describe('extracted policy rules', () => {
  it('flags newly-introduced stacking only', () => {
    expect(detectStackingFromDates([day(1), day(3)], [day(1), day(2)])).toEqual([
      `Hard sessions on consecutive days: ${day(1)} and ${day(2)}.`,
    ])
    // Pre-existing back-to-back days are not re-flagged.
    expect(detectStackingFromDates([day(1), day(2)], [day(1), day(2)])).toEqual([])
    expect(detectStackingFromDates([day(1), day(3)], [day(3), day(3)])[0]).toMatch(/stacked on/)
  })

  it('enforces sport duration caps (growth only when editing)', () => {
    expect(durationCapViolation('run', 200)).toMatch(/exceeds the 180m cap/)
    expect(durationCapViolation('run', 200, 200)).toBeNull()
    expect(durationCapViolation('bike', 300)).toBeNull()
  })

  it('checks race-week growth and phase caps', () => {
    const r = checkWeekLoad({ weekNumber: 3, phase: 'build', isRaceWeek: false, baselineMin: 600, beforeMin: 600, afterMin: 700 })
    expect(r.allowed).toBeCloseTo(682)
    expect(r.phaseCapExceeded).toMatch(/load cap exceeded/)
    const race = checkWeekLoad({ weekNumber: 9, phase: 'race', isRaceWeek: true, baselineMin: 300, beforeMin: 300, afterMin: 320 })
    expect(race.raceWeekExceeded).toMatch(/cannot grow/)
  })
})

describe('evaluateMove', () => {
  it('is a no-op when the date does not change', () => {
    const r = evaluateMove({ sessions: [hardRun(1, 2)], sessionId: 1, newDate: day(2) })
    expect(r).toMatchObject({ ok: true, hard: [], soft: [] })
  })

  it('blocks a hard session next to another hard day', () => {
    const r = evaluateMove({ sessions: [hardRun(1, 2), hardRun(2, 4)], sessionId: 1, newDate: day(3) })
    expect(r.ok).toBe(false)
    expect(r.hard[0]).toMatchObject({ code: 'hard_consecutive', severity: 'hard', date: day(3) })
    expect(r.hard[0]?.message).toBe('2nd hard day in a row next to Thu')
  })

  it('blocks two hard sessions on the same day', () => {
    const r = evaluateMove({ sessions: [hardRun(1, 2), hardRun(2, 5)], sessionId: 1, newDate: day(5) })
    expect(r.hard.map((i) => i.code)).toContain('hard_same_day')
  })

  it('allows easy sessions anywhere', () => {
    const r = evaluateMove({ sessions: [hardRun(1, 2), s(2, { scheduledDate: day(4) })], sessionId: 2, newDate: day(3) })
    expect(r.ok).toBe(true)
    expect(r.soft).toEqual([])
  })

  it('catches Sunday → Monday adjacency across the week boundary', () => {
    const nextMon = hardRun(2, 8)
    const r = evaluateMove({ sessions: [hardRun(1, 3), nextMon], sessionId: 1, newDate: day(7) })
    expect(r.hard[0]?.message).toBe('2nd hard day in a row next to Mon')
  })

  it('warns (soft) about a long run the day after a long ride', () => {
    const longRide = s(1, { type: 'bike', title: 'Long ride', durationMin: 210, scheduledDate: day(6) })
    const longRun = s(2, { type: 'run', title: 'Long run', durationMin: 100, scheduledDate: day(3) })
    const r = evaluateMove({ sessions: [longRide, longRun], sessionId: 2, newDate: day(7) })
    expect(r.ok).toBe(true)
    expect(r.soft[0]).toMatchObject({ code: 'long_spacing', message: 'Long run the day after long ride' })
  })

  it('warns when the week exceeds the max number of hard days', () => {
    const sessions = [hardRun(1, 1), hardRun(2, 3), hardRun(3, 5), hardRun(4, 9)]
    const r = evaluateMove({ sessions, sessionId: 4, newDate: day(7), targetWeekStart: MON })
    expect(r.ok).toBe(true)
    expect(r.soft.map((i) => i.code)).toContain('max_hard_days')
  })

  it('rejects dates outside the plan', () => {
    const r = evaluateMove({ sessions: [s(1)], sessionId: 1, newDate: day(0), planStartDate: MON, planEndDate: day(60) })
    expect(r.hard[0]?.code).toBe('out_of_plan')
  })

  it('warns on race-week moves and blocks cross-week growth into a race week', () => {
    const within = evaluateMove({ sessions: [s(1, { scheduledDate: day(2) })], sessionId: 1, newDate: day(3), isRaceWeek: true })
    expect(within.soft.map((i) => i.code)).toContain('race_week')
    const across = evaluateMove({ sessions: [s(1, { scheduledDate: day(2) })], sessionId: 1, newDate: day(9), isRaceWeek: true })
    expect(across.hard.map((i) => i.code)).toContain('race_week_growth')
  })

  it('soft-warns when a cross-week move busts the phase cap', () => {
    const target = [s(10, { scheduledDate: day(8), durationMin: 100 })]
    const r = evaluateMove({
      sessions: [s(1, { scheduledDate: day(2), durationMin: 90 }), ...target],
      sessionId: 1,
      newDate: day(9),
      targetWeek: { weekNumber: 2, phase: 'build', baselineMin: 100 },
    })
    expect(r.ok).toBe(true)
    expect(r.soft.map((i) => i.code)).toContain('phase_load_cap')
  })

  it('soft-warns about moving into the past and ignores rest sessions', () => {
    const r = evaluateMove({
      sessions: [s(1, { scheduledDate: day(5) }), s(2, { type: 'rest', title: 'hard rest', scheduledDate: day(1) })],
      sessionId: 1,
      newDate: day(1),
      todayIso: day(3),
    })
    expect(r.soft.map((i) => i.code)).toEqual(['past_date'])
    expect(isoDayOfWeek(day(7))).toBe(7)
  })
})
