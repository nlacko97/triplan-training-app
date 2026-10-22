import { describe, it, expect } from 'vitest'
import {
  buildOutlineSkeleton,
  pickDiagnosticWeek,
  renderPlanSummary,
  shouldRampVolume,
  type SkeletonInputRace,
} from '../../server/services/plan/skeleton'
import type { TrainingHistorySummary } from '../../server/services/plan/history'
import type { PlanGenerationInput } from '~~/shared/schemas/plan'

function histStub(overrides: {
  avgHours?: number
  recentRaces?: TrainingHistorySummary['recentRaces']
}): TrainingHistorySummary {
  return {
    windowWeeks: 12,
    weeksWithData: 10,
    weekly: {
      avgHours: overrides.avgHours ?? 8,
      medianHours: overrides.avgHours ?? 8,
      peakHours: (overrides.avgHours ?? 8) + 2,
      avgSessions: 6,
      consistencyPct: 80,
    },
    perSport: {
      swim: { avgWeeklyHours: 1, sessionsPerWeek: 2, longestSessionMin: 45, shareOfTotalPct: 15 },
      bike: { avgWeeklyHours: 4, sessionsPerWeek: 3, longestSessionMin: 180, shareOfTotalPct: 45 },
      run: { avgWeeklyHours: 2, sessionsPerWeek: 3, longestSessionMin: 90, shareOfTotalPct: 30 },
      strength: { avgWeeklyHours: 0.5, sessionsPerWeek: 1, longestSessionMin: 40, shareOfTotalPct: 10 },
    },
    intensity: { easyPct: 75, moderatePct: 15, hardPct: 10 },
    form: { currentCtl: 60, ctlTrend: 'rising', last7dLoad: 400 },
    wellness: { avgSleepHours: 7.5, avgHrv: 65, avgReadiness: 70, redFlags: [] },
    adherence: { completionPct: 85, mostSkippedSport: 'swim' },
    recentRaces: overrides.recentRaces ?? [],
  }
}

/**
 * Skeleton tests. These guard the periodisation correctness fixes the LLM
 * outline used to get wrong: deload cadence, mandatory recovery after every
 * race, peak/taper placement, stale "upcoming X" focus text.
 */

function baseInput(overrides: Partial<PlanGenerationInput> = {}): PlanGenerationInput {
  return {
    startDate: '2026-06-01',
    races: [{ raceId: 1, priority: 'A' }],
    weeklyHoursTarget: 10,
    availableDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
    preferredLongRideDay: 'saturday',
    preferredLongRunDay: 'thursday',
    preferredRestDay: 'sunday',
    periodization: 'three_build_one_deload',
    focusPrompt: null,
    ...overrides,
  }
}

function race(
  id: number,
  name: string,
  raceDate: string,
  priority: 'A' | 'B' | 'C',
): SkeletonInputRace {
  return { id, name, raceDate, priority }
}

describe('buildOutlineSkeleton', () => {
  it('places taper, peak, and base around a single A-race in a 12-week plan', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput(),
      startDate: '2026-06-01', // Monday
      weeksCount: 12,
      races: [race(1, 'Big A', '2026-08-23', 'A')], // week 12 (Sun)
    })

    expect(weeks).toHaveLength(12)
    // First 2 weeks = base
    expect(weeks[0]!.phase).toBe('base')
    expect(weeks[1]!.phase).toBe('base')
    // Last week = race
    expect(weeks[11]!.phase).toBe('race')
    expect(weeks[11]!.isRaceWeek).toBe(true)
    // Taper the week before race
    expect(weeks[10]!.phase).toBe('taper')
    // Peak 2 weeks before race
    expect(weeks[9]!.phase).toBe('peak')
    // Middle weeks are build
    expect(weeks[5]!.phase).toBe('build')
  })

  it('places a mandatory recovery week after every B-priority race', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput({
        races: [
          { raceId: 1, priority: 'A' },
          { raceId: 2, priority: 'B' },
        ],
      }),
      startDate: '2026-06-01',
      weeksCount: 16,
      races: [
        race(2, 'Mid B', '2026-07-12', 'B'), // week 6 Sun
        race(1, 'Big A', '2026-09-20', 'A'), // week 16 Sun
      ],
    })

    // Week 6 is the B race
    expect(weeks[5]!.phase).toBe('race')
    // Week 7 must be recovery (the bug we're fixing — build straight after race)
    expect(weeks[6]!.phase).toBe('recovery')
    expect(weeks[6]!.focus).toMatch(/recovery after mid b/i)
  })

  it('does not call a finished race "upcoming" in focus/notes copy', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput({
        races: [
          { raceId: 1, priority: 'A' },
          { raceId: 2, priority: 'B' },
        ],
      }),
      startDate: '2026-06-01',
      weeksCount: 16,
      races: [
        race(2, 'Olympic', '2026-07-12', 'B'),
        race(1, 'Half-Iron', '2026-09-20', 'A'),
      ],
    })

    // Week 7 is recovery after Olympic — must not call Olympic "upcoming"
    const recovery = weeks[6]!
    expect(recovery.focus.toLowerCase()).not.toMatch(/upcoming.*olympic/)
    expect(recovery.focus.toLowerCase()).toContain('olympic') // it references the race
    // Race context should put Olympic in racesBefore for week 7
    expect(recovery.raceContext.racesBefore.length).toBeGreaterThan(0)
    expect(recovery.raceContext.racesBefore[0]!.name).toBe('Olympic')
  })

  it('applies 3:1 deload cadence on contiguous build weeks', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput({ periodization: 'three_build_one_deload' }),
      startDate: '2026-06-01',
      weeksCount: 12,
      races: [race(1, 'A race', '2026-08-23', 'A')],
    })

    // Weeks 1-2 = base, week 12 = race, week 11 = taper, week 10 = peak
    // Build weeks: 3,4,5,6,7,8,9 → every 4th counter resets at non-build.
    // Counter runs: 1(w3) 2(w4) 3(w5) [DELOAD w6, counter=0] 1(w7) 2(w8) 3(w9)
    expect(weeks[5]!.isDeload).toBe(true)  // week 6
    expect(weeks[2]!.isDeload).toBe(false) // week 3 (just first build)
    expect(weeks[3]!.isDeload).toBe(false)
    expect(weeks[4]!.isDeload).toBe(false)
    expect(weeks[6]!.isDeload).toBe(false) // counter reset after deload
  })

  it('applies 2:1 deload cadence', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput({ periodization: 'two_build_one_deload' }),
      startDate: '2026-06-01',
      weeksCount: 10,
      races: [race(1, 'A race', '2026-08-02', 'A')], // week 10
    })
    // Base w1-2, race w10, taper w9, peak w8. Build: 3,4,5,6,7.
    // 2:1 cadence (cycle=3): 1(w3) 2(w4) [DELOAD w5] 1(w6) 2(w7)
    expect(weeks[4]!.isDeload).toBe(true) // week 5
  })

  it('linear periodisation has no deload weeks', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput({ periodization: 'linear' }),
      startDate: '2026-06-01',
      weeksCount: 12,
      races: [race(1, 'A race', '2026-08-23', 'A')],
    })
    expect(weeks.every((w) => !w.isDeload)).toBe(true)
  })

  it('hours target follows phase multipliers', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput({ weeklyHoursTarget: 10 }),
      startDate: '2026-06-01',
      weeksCount: 12,
      races: [race(1, 'A race', '2026-08-23', 'A')],
    })
    const peakWeek = weeks.find((w) => w.phase === 'peak')!
    const taperWeek = weeks.find((w) => w.phase === 'taper')!
    const raceWeek = weeks.find((w) => w.phase === 'race')!
    expect(peakWeek.hoursTarget).toBeGreaterThan(10) // peak ~1.15x
    expect(taperWeek.hoursTarget).toBeLessThan(6) // taper ~0.5x
    expect(raceWeek.hoursTarget).toBeLessThanOrEqual(4) // race ~0.4x
  })

  it('race week recovery is skipped when next race or taper immediately follows', () => {
    // Two races a single week apart — recovery between them would conflict
    // with the taper into the second race.
    const weeks = buildOutlineSkeleton({
      input: baseInput({
        races: [
          { raceId: 1, priority: 'A' },
          { raceId: 2, priority: 'B' },
        ],
      }),
      startDate: '2026-06-01',
      // B in week 4, A in week 6 → week 5 should be taper (A-1), not recovery.
      weeksCount: 6,
      races: [
        race(2, 'B race', '2026-06-28', 'B'), // week 4
        race(1, 'A race', '2026-07-12', 'A'), // week 6
      ],
    })
    expect(weeks[3]!.phase).toBe('race') // B
    expect(weeks[4]!.phase).toBe('taper') // taper into A wins over recovery
    expect(weeks[5]!.phase).toBe('race') // A
  })

  it('per-week race context surfaces only the freshest past race and next ahead', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput({
        races: [
          { raceId: 1, priority: 'A' },
          { raceId: 2, priority: 'B' },
          { raceId: 3, priority: 'C' },
        ],
      }),
      startDate: '2026-06-01',
      weeksCount: 20,
      races: [
        race(3, 'C race', '2026-06-21', 'C'), // week 3
        race(2, 'B race', '2026-07-26', 'B'), // week 8
        race(1, 'A race', '2026-10-18', 'A'), // week 20
      ],
    })
    // Week 10 (after B): racesBefore = [B (freshest), C]; racesAhead = [A]
    const w10 = weeks[9]!
    expect(w10.raceContext.racesBefore[0]!.name).toBe('B race') // freshest first
    expect(w10.raceContext.racesAhead[0]!.name).toBe('A race')
    expect(w10.raceContext.racesAhead).toHaveLength(1)
  })

  it('renderPlanSummary produces a non-empty deterministic summary', () => {
    const races: SkeletonInputRace[] = [race(1, 'A race', '2026-08-23', 'A')]
    const weeks = buildOutlineSkeleton({
      input: baseInput(),
      startDate: '2026-06-01',
      weeksCount: 12,
      races,
    })
    const summary = renderPlanSummary({
      weeks,
      races,
      periodization: 'three_build_one_deload',
      weeklyHoursTarget: 10,
    })
    expect(summary.length).toBeGreaterThan(20)
    expect(summary).toContain('A race')
    expect(summary).toContain('3:1')
  })
})

describe('buildOutlineSkeleton — history personalisation', () => {
  it('ramps base-phase weeks from baseline up to target when history is well below target', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput({ weeklyHoursTarget: 12 }),
      startDate: '2026-06-01',
      weeksCount: 12,
      races: [race(1, 'A race', '2026-08-23', 'A')],
      history: histStub({ avgHours: 6 }),
    })
    // Base weeks = 1 and 2. rampStart=clamp(6, 6, 10.2)=6 → week1=6, week2=12.
    expect(weeks[0]!.phase).toBe('base')
    expect(weeks[1]!.phase).toBe('base')
    expect(weeks[0]!.hoursTarget).toBeCloseTo(6, 1)
    expect(weeks[1]!.hoursTarget).toBeCloseTo(12, 1)
    // Build weeks hold full target.
    const firstBuild = weeks.find((w) => w.phase === 'build' && !w.isDeload)!
    expect(firstBuild.hoursTarget).toBeCloseTo(12, 1)
  })

  it('does not ramp when history is already near target', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput({ weeklyHoursTarget: 10 }),
      startDate: '2026-06-01',
      weeksCount: 12,
      races: [race(1, 'A race', '2026-08-23', 'A')],
      history: histStub({ avgHours: 11 }),
    })
    // Base default = 0.85 × 10 = 8.5 for both base weeks (no ramp).
    expect(weeks[0]!.hoursTarget).toBeCloseTo(8.5, 1)
    expect(weeks[1]!.hoursTarget).toBeCloseTo(8.5, 1)
  })

  it('behaves identically to no-history when history is null', () => {
    const withNull = buildOutlineSkeleton({
      input: baseInput({ weeklyHoursTarget: 10 }),
      startDate: '2026-06-01',
      weeksCount: 12,
      races: [race(1, 'A race', '2026-08-23', 'A')],
      history: null,
    })
    expect(withNull[0]!.hoursTarget).toBeCloseTo(8.5, 1)
  })

  it('opens with a recovery week when a race was raced shortly before plan start', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput(),
      startDate: '2026-06-01',
      weeksCount: 12,
      races: [race(1, 'A race', '2026-08-23', 'A')],
      history: histStub({
        avgHours: 9,
        recentRaces: [
          { date: '2026-05-25', sport: 'run', durationMin: 90, daysBeforeToday: 3 },
        ],
      }),
    })
    // Race 7 days before plan start → week 1 forced to recovery.
    expect(weeks[0]!.phase).toBe('recovery')
  })

  it('opens with recovery for a long race within 28 days but not a short one within 20', () => {
    const longRace = buildOutlineSkeleton({
      input: baseInput(),
      startDate: '2026-06-01',
      weeksCount: 12,
      races: [race(1, 'A race', '2026-08-23', 'A')],
      history: histStub({
        avgHours: 9,
        recentRaces: [
          { date: '2026-05-10', sport: 'bike', durationMin: 300, daysBeforeToday: 18 }, // 22d before start, long
        ],
      }),
    })
    expect(longRace[0]!.phase).toBe('recovery')

    const shortRace = buildOutlineSkeleton({
      input: baseInput(),
      startDate: '2026-06-01',
      weeksCount: 12,
      races: [race(1, 'A race', '2026-08-23', 'A')],
      history: histStub({
        avgHours: 9,
        recentRaces: [
          { date: '2026-05-12', sport: 'run', durationMin: 60, daysBeforeToday: 16 }, // 20d before start, short
        ],
      }),
    })
    expect(shortRace[0]!.phase).toBe('base')
  })
})

describe('shouldRampVolume', () => {
  it('is true when avg hours are below the base default', () => {
    expect(shouldRampVolume(histStub({ avgHours: 6 }), 12)).toBe(true)
  })
  it('is false when avg hours meet or exceed the base default', () => {
    expect(shouldRampVolume(histStub({ avgHours: 11 }), 12)).toBe(false)
  })
  it('is false with null history', () => {
    expect(shouldRampVolume(null, 12)).toBe(false)
  })
})

describe('base-phase length scales with plan length', () => {
  const aRaceWeeksOut = (weeksCount: number): SkeletonInputRace => {
    // A race on the Sunday of the final week.
    const start = new Date('2026-06-01T00:00:00Z')
    start.setUTCDate(start.getUTCDate() + (weeksCount - 1) * 7 + 6)
    return race(1, 'A race', start.toISOString().slice(0, 10), 'A')
  }
  const countBase = (weeksCount: number): number =>
    buildOutlineSkeleton({
      input: baseInput(),
      startDate: '2026-06-01',
      weeksCount,
      races: [aRaceWeeksOut(weeksCount)],
    }).filter((w) => w.phase === 'base').length

  it('uses 2 base weeks for a short plan', () => {
    expect(countBase(12)).toBe(2)
  })
  it('uses 3 base weeks for a 16+ week plan', () => {
    expect(countBase(18)).toBe(3)
  })
  it('uses 4 base weeks for a 24+ week plan', () => {
    expect(countBase(30)).toBe(4)
  })
})

describe('pickDiagnosticWeek', () => {
  it('returns week 1 for a normal plan that opens in base', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput(),
      startDate: '2026-06-01',
      weeksCount: 12,
      races: [race(1, 'A race', '2026-08-23', 'A')],
    })
    expect(pickDiagnosticWeek(weeks)).toBe(1)
  })

  it('skips an opening recovery week (recent race) so tests do not land in it', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput(),
      startDate: '2026-06-01',
      weeksCount: 12,
      races: [race(1, 'A race', '2026-08-23', 'A')],
      history: histStub({
        avgHours: 9,
        recentRaces: [
          { date: '2026-05-25', sport: 'run', durationMin: 90, daysBeforeToday: 3 },
        ],
      }),
    })
    expect(weeks[0]!.phase).toBe('recovery')
    // Diagnostic week must be the first base week, not the recovery week.
    expect(pickDiagnosticWeek(weeks)).toBe(2)
  })

  it('returns null when the plan has no base/build week (all taper + race)', () => {
    const weeks = buildOutlineSkeleton({
      input: baseInput(),
      startDate: '2026-06-01',
      weeksCount: 2,
      races: [race(1, 'A race', '2026-06-14', 'A')], // week 2
    })
    // 2-week plan → [taper, race]; nowhere safe for an all-out test.
    expect(pickDiagnosticWeek(weeks)).toBeNull()
  })
})
