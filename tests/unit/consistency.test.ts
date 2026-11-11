import { describe, expect, it } from 'vitest'
import { addIso, longestBreak, planDone, sessionsPerWeek, streaks, typicalWeek, typicalWeekTakeaway } from '../../shared/consistency'

const run = (from: string, n: number) => Array.from({ length: n }, (_, i) => addIso(from, i))

describe('streaks', () => {
  it('counts a streak straight across the Oct 25 DST change (the old card split it)', () => {
    // 28 days Oct 14 → Nov 10 spans Europe's clock change on Oct 25
    const days = run('2026-10-14', 28)
    expect(streaks(days, '2026-11-10')).toEqual({ current: 28, longest: 28 })
  })
  it('keeps longest ≥ current and picks the best earlier run', () => {
    const days = [...run('2026-08-01', 21), ...run('2026-10-20', 5)]
    expect(streaks(days, '2026-10-24')).toEqual({ current: 5, longest: 21 })
  })
  it('lets today be empty without breaking the streak, but not yesterday too', () => {
    const days = run('2026-11-01', 5) // Nov 1-5
    expect(streaks(days, '2026-11-06').current).toBe(5)
    expect(streaks(days, '2026-11-07').current).toBe(0)
  })
  it('handles no data', () => {
    expect(streaks([], '2026-11-10')).toEqual({ current: 0, longest: 0 })
  })
})

describe('typicalWeek', () => {
  // Mon 2 Nov → Sun 15 Nov 2026: two of each weekday
  const acts = [
    { date: '2026-11-07', sport: 'bike', load: 200, minutes: 240 }, // Sat
    { date: '2026-11-14', sport: 'bike', load: 120, minutes: 150 }, // Sat
    { date: '2026-11-14', sport: 'run', load: 40, minutes: 30 }, // Sat
    { date: '2026-11-03', sport: 'swim', load: 50, minutes: 45 }, // Tue
    { date: '2026-11-10', sport: 'swim', load: 30, minutes: 30 }, // Tue
    { date: '2026-11-04', sport: 'walk', load: 10, minutes: 20 }, // Wed, folds into other
  ]
  const w = typicalWeek(acts, '2026-11-02', '2026-11-15')
  it('averages load and minutes per weekday over every such day, rest days included', () => {
    expect(w[5]).toMatchObject({ weekday: 5, occurrences: 2, avgLoad: 180, avgMin: 210 })
    expect(w[1]).toMatchObject({ avgLoad: 40, avgMin: 38 })
    expect(w[0]).toMatchObject({ avgLoad: 0, avgMin: 0, bySport: [] })
  })
  it('splits each weekday by sport and folds unknown sports into other', () => {
    expect(w[5]!.bySport).toEqual([{ sport: 'bike', avgLoad: 160 }, { sport: 'run', avgLoad: 20 }])
    expect(w[2]!.bySport).toEqual([{ sport: 'other', avgLoad: 5 }])
  })
  it('names the big and the lightest day, or says the week is even', () => {
    expect(typicalWeekTakeaway(w)).toBe('Saturday is your big day (avg 180); Monday your lightest (avg 0).')
    const flat = typicalWeek(
      [0, 1, 2, 3, 4, 5, 6].map((i) => ({ date: addIso('2026-11-02', i), sport: 'run', load: 50 + i, minutes: 40 })),
      '2026-11-02',
      '2026-11-08',
    )
    expect(typicalWeekTakeaway(flat)).toBe('Your load is spread evenly across the week.')
    expect(typicalWeekTakeaway(typicalWeek([], '2026-11-02', '2026-11-02'))).toBeNull()
  })
})

describe('sessionsPerWeek', () => {
  // 2 weeks: Mon 2 Nov → Sun 15 Nov
  const acts = [
    { date: '2026-11-02', sport: 'swim' }, { date: '2026-11-05', sport: 'swim' }, { date: '2026-11-09', sport: 'swim' },
    { date: '2026-11-03', sport: 'bike' }, { date: '2026-11-07', sport: 'bike' },
    { date: '2026-11-04', sport: 'run' }, { date: '2026-11-04', sport: 'strength' },
  ]
  it('is sessions per week against the plan for the same span', () => {
    const planned = [
      { date: '2026-11-02', type: 'swim' }, { date: '2026-11-04', type: 'swim' }, { date: '2026-11-09', type: 'swim' }, { date: '2026-11-11', type: 'swim' },
      { date: '2026-11-07', type: 'bike' },
    ]
    expect(sessionsPerWeek(acts, planned, '2026-11-02', '2026-11-15')).toEqual([
      { sport: 'swim', actual: 1.5, planned: 2 },
      { sport: 'bike', actual: 1, planned: 0.5 },
      { sport: 'run', actual: 0.5, planned: 0 },
    ])
  })
  it('has no planned numbers without a plan', () => {
    expect(sessionsPerWeek(acts, null, '2026-11-02', '2026-11-15').every((r) => r.planned === null)).toBe(true)
  })
})

describe('longestBreak', () => {
  it('finds the longest gap between trained days', () => {
    const days = ['2026-10-10', '2026-10-11', '2026-10-16', '2026-10-17', '2026-10-19']
    expect(longestBreak(days, '2026-10-01', '2026-10-19')).toEqual({ days: 4, start: '2026-10-12', end: '2026-10-15', ongoing: false })
  })
  it('reports a break that is still running', () => {
    expect(longestBreak(['2026-11-01', '2026-11-02'], '2026-10-20', '2026-11-10')).toEqual({ days: 8, start: '2026-11-03', end: '2026-11-10', ongoing: true })
  })
  it('is null when nothing was trained or there was never a gap', () => {
    expect(longestBreak([], '2026-10-01', '2026-10-10')).toBeNull()
    expect(longestBreak(run('2026-10-01', 10), '2026-10-01', '2026-10-10')).toBeNull()
  })
})

describe('planDone', () => {
  const planned = [
    { sessionId: 'a', weekNumber: 1, sessionDate: '2026-11-02', type: 'run' },
    { sessionId: 'b', weekNumber: 1, sessionDate: '2026-11-03', type: 'bike' },
    { sessionId: 'c', weekNumber: 1, sessionDate: '2026-11-04', type: 'swim' },
    { sessionId: 'd', weekNumber: 1, sessionDate: '2026-11-20', type: 'run' }, // future: ignored
  ]
  it('counts matched sessions, falls back to a same-sport day only when there is no match row', () => {
    const done = new Set(['a_1'])
    const known = new Set(['a_1', 'b_1']) // b has a row (unmatched), c has none
    const sports = new Map([['2026-11-03', new Set(['bike'])], ['2026-11-04', new Set(['swim'])]])
    expect(planDone(planned, done, known, sports, '2026-11-10', '2026-11-01')).toEqual({ done: 2, planned: 3, pct: 67 })
  })
  it('is null with nothing planned', () => {
    expect(planDone([], new Set(), new Set(), new Map(), '2026-11-10', '2026-11-01').pct).toBeNull()
  })
})
