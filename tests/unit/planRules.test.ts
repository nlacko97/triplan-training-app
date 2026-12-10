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
  STACKING_CODES,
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
  it('detects high intensity from title and target', () => {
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

describe('classification from the workout structure', () => {
  // The real Thursday ride of 2026-11-26: its note mentions another session.
  const z2Ride = (id: number, d: number) =>
    s(id, {
      type: 'bike',
      title: 'Trainer Z2 40′',
      description: 'Easy spin to keep bike frequency up after the hard swim. IF 0.70 or lower.',
      durationMin: 40,
      target: { workoutText: '- 5m 50-60%\n- 30m 62-70%\n- 5m 50-55%' },
      scheduledDate: day(d),
    })
  const vo2Bike = (id: number, d: number) =>
    s(id, {
      type: 'bike',
      title: 'Bike 30/15s',
      durationMin: 60,
      target: {
        workoutText: [
          'Warmup',
          '- 15m 55-70%',
          '',
          '13x',
          '- 30s 125-130%',
          '- 15s 50%',
          '',
          '- 5m 50%',
          '',
          '13x',
          '- 30s 125-130%',
          '- 15s 50%',
          '',
          'Cooldown',
          '- 10m 50%',
        ].join('\n'),
      },
      scheduledDate: day(d),
    })

  it('a Z2 ride is easy even when its note says "hard"', () => {
    expect(isHighIntensity(z2Ride(1, 4))).toBe(false)
    expect(classifyIntensity(z2Ride(1, 4))).toBe('easy')
  })

  it('never reads the description, even without a workout', () => {
    const note = s(1, { title: 'Endurance ride', description: 'Day after the hard track session.' })
    expect(isHighIntensity(note)).toBe(false)
  })

  it('VO2 30/15 work at 125-130% FTP is hard', () => {
    expect(isHighIntensity(vo2Bike(1, 2))).toBe(true)
    expect(classifyIntensity(vo2Bike(1, 2))).toBe('hard')
  })

  it('a title like "Track 5×1 km threshold" is hard', () => {
    expect(isHighIntensity(s(1, { type: 'run', title: 'Track 5×1 km threshold' }))).toBe(true)
    // Absolute paces can't be judged without the athlete's threshold: the title decides.
    const abs = s(1, {
      type: 'run',
      title: 'Track 5×1 km threshold',
      target: { workoutText: '- 15m Z2 HR\n\n5x\n- 1km 4:30/km Pace\n- 2m Z1 HR\n\n- 10m Z1 HR' },
    })
    expect(isHighIntensity(abs)).toBe(true)
  })

  it('judges a swim with no keywords from its CSS-pace work', () => {
    const css = s(1, {
      type: 'swim',
      title: 'Swim 2.3k',
      target: {
        workoutText: [
          'Warmup',
          '- 400mtr 75-85% Pace',
          '',
          '6x',
          '- 200mtr 98-102% Pace',
          '- 20s intensity=rest',
          '',
          'Cooldown',
          '- 200mtr 70-80% Pace',
        ].join('\n'),
      },
    })
    expect(isHighIntensity(css)).toBe(true)
    const aerobic = s(1, {
      type: 'swim',
      title: 'Swim 2k',
      target: { workoutText: '4x\n- 400mtr 80-88% Pace\n- 30s intensity=rest' },
    })
    expect(isHighIntensity(aerobic)).toBe(false)
    expect(classifyIntensity(aerobic)).toBe('easy')
  })

  it('reads HR-zone runs without the athlete settings', () => {
    const hr = (workoutText: string) => s(1, { type: 'run', title: 'Run', target: { workoutText } })
    expect(isHighIntensity(hr('- 10m Z2 HR\n\n4x\n- 6m Z4 HR\n- 2m Z1 HR\n\n- 10m Z1 HR'))).toBe(true)
    expect(classifyIntensity(hr('- 50m Z2 HR'))).toBe('easy')
  })

  it('judges AI structure blocks when there is no workout text', () => {
    const blocks = (zone: string) =>
      s(1, {
        title: 'Ride',
        description: 'Keep it easy: the hard run is tomorrow.',
        target: {
          structure: {
            blocks: [
              { kind: 'warmup', durationMin: 10, target: { zone: 'Z1' } },
              { kind: 'main', durationMin: 0.5 }, // an untargeted rest between blocks
              { kind: 'set', durationMin: 40, reps: { count: 4, steps: [{ durationMin: 8, target: { zone } }, { durationMin: 2 }] } },
              { kind: 'cooldown', durationMin: 10, target: { zone: 'Z1' } },
            ],
          },
        },
      })
    expect(classifyIntensity(blocks('Z2'))).toBe('easy')
    expect(classifyIntensity(blocks('Z4 threshold'))).toBe('hard')
  })

  it('lets a Z2 ride stay next to a moved VO2 session (2026-11-24 regression)', () => {
    // VO2 bike Tue → Wed (day 3); Thu (day 4) is the Z2 ride.
    const sessions = [vo2Bike(1, 2), z2Ride(2, 4)]
    const r = evaluateMove({ sessions, sessionId: 1, newDate: day(3) })
    expect(r).toMatchObject({ ok: true, hard: [], soft: [] })
  })

  it('the real move: VO2 bike Tue 2026-11-24 → Wed next to Thursday\'s coach swim saves, with a warning', () => {
    const vo2 = {
      ...vo2Bike(841, 2),
      title: 'VO2 30/15s: 3 × 13×(30″ @ 290–310 W / 15″ easy)',
      scheduledDate: '2026-11-24',
    }
    const swim = s(844, {
      type: 'swim',
      title: 'Coach swim: paddles + parachute, 3×200 getting faster',
      description: "The week's swim quality.",
      target: { workoutText: '- 600mtr 75-85% Pace\n\n5x\n- 100mtr 98-102% Pace\n- 18s intensity=rest\n\n3x\n- 200mtr 95-100% Pace\n- 30s intensity=rest' },
      scheduledDate: '2026-11-26',
    })
    const ride = { ...z2Ride(845, 4), scheduledDate: '2026-11-26' }
    const run = s(842, { type: 'run', title: 'Easy run 55′ with 6×1′ cadence blocks', scheduledDate: '2026-11-25' })
    const r = evaluateMove({ sessions: [vo2, run, swim, ride], sessionId: 841, newDate: '2026-11-25', planStartDate: '2026-11-02', planEndDate: '2027-07-11' })
    expect(r.ok).toBe(true)
    expect(r.hard).toEqual([])
    expect(r.soft).toEqual([
      {
        code: 'hard_consecutive',
        severity: 'soft',
        date: '2026-11-25',
        message: 'Wed: VO2 30/15s makes 2 hard days in a row (Thu: Coach swim)',
      },
    ])
  })

  it('the author label wins over structure and title', () => {
    expect(isHighIntensity({ ...vo2Bike(1, 2), intensityLabel: 'easy' })).toBe(false)
    expect(classifyIntensity({ ...z2Ride(1, 2), intensityLabel: 'hard' })).toBe('hard')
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

  it('allows a hard session next to another hard day, with a warning naming both', () => {
    const r = evaluateMove({ sessions: [hardRun(1, 2), hardRun(2, 4)], sessionId: 1, newDate: day(3) })
    expect(r.ok).toBe(true)
    expect(r.hard).toEqual([])
    expect(r.soft[0]).toMatchObject({ code: 'hard_consecutive', severity: 'soft', date: day(3) })
    expect(r.soft[0]?.message).toBe('Wed: Threshold intervals makes 2 hard days in a row (Thu: Threshold intervals)')
  })

  it('counts the whole run of hard days', () => {
    const sessions = [hardRun(1, 2), s(2, { type: 'bike', title: 'VO2 bike: 5×4′', scheduledDate: day(4) }), hardRun(3, 6)]
    const r = evaluateMove({ sessions, sessionId: 3, newDate: day(5) })
    expect(r.soft.map((i) => i.message)).toEqual(['Fri: Threshold intervals makes 2 hard days in a row (Thu: VO2 bike)'])
    const r2 = evaluateMove({ sessions: [...sessions, hardRun(4, 3)], sessionId: 3, newDate: day(5) })
    expect(r2.soft[0]?.message).toBe(
      'Fri: Threshold intervals makes 4 hard days in a row (Tue: Threshold intervals · Wed: Threshold intervals · Thu: VO2 bike)',
    )
  })

  it('allows two hard sessions on the same day, with a warning', () => {
    const r = evaluateMove({ sessions: [hardRun(1, 2), hardRun(2, 5)], sessionId: 1, newDate: day(5) })
    expect(r.ok).toBe(true)
    expect(r.soft.find((i) => i.code === 'hard_same_day')?.message).toBe(
      'Fri: Threshold intervals makes 2 hard sessions that day (with Threshold intervals)',
    )
  })

  it('marks stacking as the kind of warning shown after the move', () => {
    expect(STACKING_CODES.has('hard_consecutive')).toBe(true)
    expect(STACKING_CODES.has('hard_same_day')).toBe(true)
    expect(STACKING_CODES.has('crowded_day')).toBe(false)
  })

  it('allows easy sessions anywhere', () => {
    const r = evaluateMove({ sessions: [hardRun(1, 2), s(2, { scheduledDate: day(4) })], sessionId: 2, newDate: day(3) })
    expect(r.ok).toBe(true)
    expect(r.soft).toEqual([])
  })

  it('catches Sunday → Monday adjacency across the week boundary', () => {
    const nextMon = hardRun(2, 8)
    const r = evaluateMove({ sessions: [hardRun(1, 3), nextMon], sessionId: 1, newDate: day(7) })
    expect(r.soft[0]?.message).toBe('Sun: Threshold intervals makes 2 hard days in a row (Mon: Threshold intervals)')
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
