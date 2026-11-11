import { describe, expect, it } from 'vitest'
import { addDaysIso, buildPulse, highlightsFor, weekStartIso, type HistoryRow, type PulseRow } from '../../shared/friendsHighlights'
import { summarizeReactions } from '../../server/services/friends/reactions'

let nextId = 1
function row(date: string, sport: string, over: Partial<HistoryRow> = {}): HistoryRow {
  return {
    id: nextId++,
    sport,
    date,
    timeOfDay: 'morning',
    movingTimeSec: 3600,
    distanceM: sport === 'swim' ? 2000 : sport === 'bike' ? 30000 : 10000,
    elevationGainM: 50,
    avgSpeedMps: sport === 'swim' ? 0.85 : sport === 'bike' ? 8 : 3,
    ...over,
  }
}
const kinds = (hs: { kind: string }[]) => hs.map((h) => h.kind)

describe('date helpers', () => {
  it('weekStartIso is the Monday', () => {
    expect(weekStartIso('2026-11-06')).toBe('2026-11-02') // Friday
    expect(weekStartIso('2026-11-08')).toBe('2026-11-02') // Sunday
    expect(weekStartIso('2026-11-02')).toBe('2026-11-02')
  })
  it('addDaysIso crosses months', () => {
    expect(addDaysIso('2026-11-01', -1)).toBe('2026-10-31')
  })
})

describe('highlightsFor', () => {
  it('longest run in N weeks, measured against the last longer one', () => {
    const history = [
      row('2026-09-20', 'run', { distanceM: 22000 }),
      row('2026-10-10', 'run', { distanceM: 12000 }),
      row('2026-10-17', 'run', { distanceM: 14000 }),
      row('2026-10-24', 'run', { distanceM: 15000 }),
    ]
    const item = row('2026-11-01', 'run', { distanceM: 18000 })
    const hs = highlightsFor(item, [...history, item])
    expect(hs[0]).toEqual({ kind: 'longest', label: 'Longest run in 6 weeks' })
  })

  it('no "longest" when a longer one was recent, or without enough history', () => {
    const recent = [row('2026-10-20', 'run', { distanceM: 20000 }), row('2026-10-22', 'run'), row('2026-10-24', 'run')]
    expect(kinds(highlightsFor(row('2026-11-01', 'run', { distanceM: 18000 }), recent))).not.toContain('longest')
    expect(kinds(highlightsFor(row('2026-11-01', 'run', { distanceM: 18000 }), [row('2026-10-01', 'run')]))).not.toContain('longest')
  })

  it('12+ weeks when nothing in the window beats it', () => {
    const history = [row('2026-10-01', 'bike'), row('2026-10-08', 'bike'), row('2026-10-15', 'bike')]
    const hs = highlightsFor(row('2026-11-01', 'bike', { distanceM: 120000 }), history)
    expect(hs[0]!.label).toBe('Longest ride in 12+ weeks')
  })

  it('swim · bike · run day on the last session of the day, and it beats brick', () => {
    const swim = row('2026-11-01', 'swim', { distanceM: 500 })
    const bike = row('2026-11-01', 'bike', { timeOfDay: 'afternoon', distanceM: 2000 })
    const run = row('2026-11-01', 'run', { timeOfDay: 'afternoon', distanceM: 2000 })
    const all = [swim, bike, run]
    expect(kinds(highlightsFor(run, all))).toEqual(['tri'])
    expect(kinds(highlightsFor(swim, all))).toEqual([])
  })

  it('brick: run after a ride the same day', () => {
    const bike = row('2026-11-01', 'bike', { distanceM: 2000 })
    const run = row('2026-11-01', 'run', { distanceM: 2000 })
    expect(kinds(highlightsFor(run, [bike, run]))).toEqual(['brick'])
    // A ride in the evening after a morning run isn't a brick.
    const run2 = row('2026-11-02', 'run', { distanceM: 2000 })
    const bike2 = row('2026-11-02', 'bike', { timeOfDay: 'evening', distanceM: 2000 })
    expect(kinds(highlightsFor(run2, [run2, bike2]))).not.toContain('brick')
  })

  it('comeback after three weeks off a sport', () => {
    const hs = highlightsFor(row('2026-11-01', 'swim', { distanceM: 800 }), [row('2026-10-04', 'swim', { distanceM: 800 })])
    expect(hs).toEqual([{ kind: 'comeback', label: 'First swim in 4 weeks' }])
  })

  it('streak counts consecutive days, only on the last session of the day', () => {
    const days = ['2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31'].map((d) => row(d, 'other', { distanceM: null, movingTimeSec: 1800 }))
    const a = row('2026-11-01', 'other', { distanceM: null, movingTimeSec: 1800 })
    const b = row('2026-11-01', 'other', { distanceM: null, movingTimeSec: 1800 })
    expect(highlightsFor(b, [...days, a, b])).toContainEqual({ kind: 'streak', label: 'Day 5 in a row' })
    expect(kinds(highlightsFor(a, [...days, a, b]))).not.toContain('streak')
  })

  it('big day: 4h+ across several sessions', () => {
    const a = row('2026-11-01', 'bike', { movingTimeSec: 3 * 3600, distanceM: 2000 })
    const b = row('2026-11-01', 'run', { movingTimeSec: 3600 + 20 * 60, distanceM: 2000, timeOfDay: 'afternoon' })
    expect(highlightsFor(b, [a, b], 5)).toContainEqual({ kind: 'bigday', label: '4h 20m day' })
  })

  it('biggest climb and fastest pace, capped at two', () => {
    const history = [
      row('2026-09-01', 'bike', { elevationGainM: 900, avgSpeedMps: 7 }),
      row('2026-10-01', 'bike', { elevationGainM: 200, avgSpeedMps: 7.5 }),
      row('2026-10-08', 'bike', { elevationGainM: 300, avgSpeedMps: 7.2 }),
      row('2026-10-15', 'bike', { elevationGainM: 250, avgSpeedMps: 7.1 }),
      row('2026-10-22', 'bike', { elevationGainM: 250, avgSpeedMps: 7.3 }),
    ]
    const item = row('2026-11-01', 'bike', { elevationGainM: 700, avgSpeedMps: 8, distanceM: 25000 })
    const all = highlightsFor(item, history, 5)
    expect(kinds(all)).toEqual(['fastest', 'climb'])
    expect(all[1]!.label).toBe('Biggest climb in 8 weeks')
    expect(highlightsFor(item, history)).toHaveLength(2)
  })
})

describe('buildPulse', () => {
  const p = (ownerId: string, date: string, sport: string, sec: number): PulseRow => ({ ...row(date, sport, { movingTimeSec: sec }), ownerId })
  it('sums the week so far per athlete, viewer first, quiet friends kept', () => {
    const rows = [
      p('me', '2026-11-02', 'run', 3600),
      p('me', '2026-11-02', 'swim', 1800),
      p('emma', '2026-11-05', 'bike', 7200),
      p('emma', '2026-10-30', 'bike', 9999), // last week: ignored
      p('stranger', '2026-11-03', 'run', 3600), // not visible: ignored
    ]
    const out = buildPulse(rows, ['me', 'emma', 'tom'], 'me', '2026-11-06')
    expect(out.weekStart).toBe('2026-11-02')
    expect(out.people.map((x) => x.id)).toEqual(['me', 'emma', 'tom'])
    const me = out.people[0]!
    expect(me.sessions).toBe(2)
    expect(me.movingSec).toBe(5400)
    expect(me.days[0]).toEqual(['run', 'swim'])
    expect(out.people[1]!.days[3]).toEqual(['bike'])
    expect(out.people[2]!.sessions).toBe(0)
    expect(out.total).toMatchObject({ sessions: 3, movingSec: 12600, activeDays: 2 })
    expect(out.beats.map((b) => [b.ownerId, b.day, b.sport])).toEqual([['me', 0, 'run'], ['me', 0, 'swim'], ['emma', 3, 'bike']])
  })
})

describe('summarizeReactions', () => {
  const t = (s: number) => new Date(1_700_000_000_000 + s * 1000)
  it('counts by kind, marks mine, and only shows givers the viewer may see', () => {
    const rows = [
      { workoutId: 1, userId: 'me', kind: 'fire', createdAt: t(1) },
      { workoutId: 1, userId: 'friend', kind: 'nod', createdAt: t(3) },
      { workoutId: 1, userId: 'stranger', kind: 'nod', createdAt: t(2) },
    ]
    const n = summarizeReactions(rows, 'me', (id) => id === 'friend').get(1)!
    expect(n).toEqual({ total: 3, byKind: { fire: 1, nod: 2 }, mine: 'fire', fromIds: ['friend', 'me'] })
  })
})
