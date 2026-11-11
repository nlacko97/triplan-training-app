import { describe, expect, it } from 'vitest'
import { activityPhrase, beads, buildBlocks, clusterTogether, effortBand, groupByDay, isFeature, shortHours } from '../../app/components/friends/format'
import type { ApiFeedItem } from '../../shared/friends'

describe('beads', () => {
  it('one bead per km on a run, partial last bead', () => {
    expect(beads({ sport: 'run', distanceM: 10400, movingTimeSec: 3000 })).toEqual({ full: 10, partial: 0.4, unit: '1 km' })
  })
  it('doubles the unit until it fits', () => {
    expect(beads({ sport: 'swim', distanceM: 4200, movingTimeSec: 4000 }, 40)).toEqual({ full: 21, partial: 0, unit: '200 m' })
    expect(beads({ sport: 'bike', distanceM: 180000, movingTimeSec: 20000 }, 40)?.unit).toBe('5 km')
  })
  it('falls back to 10-minute blocks without distance', () => {
    expect(beads({ sport: 'strength', distanceM: null, movingTimeSec: 2700 })).toEqual({ full: 4, partial: 0.5, unit: '10 min' })
    expect(beads({ sport: 'other', distanceM: null, movingTimeSec: null })).toBeNull()
  })
})

describe('effortBand', () => {
  it('maps bike (power) IF to words', () => {
    expect(effortBand(0.6, 'bike')?.label).toBe('Easy')
    expect(effortBand(0.81, 'bike')?.label).toBe('Steady')
    expect(effortBand(0.91, 'bike')?.label).toBe('Tempo')
    expect(effortBand(1.0, 'bike')?.label).toBe('Threshold')
    expect(effortBand(1.1, 'bike')?.label).toBe('All out')
    expect(effortBand(null, 'bike')).toBeNull()
  })
  it('uses pace cut-offs for runs: a Z2 run at 78 % of threshold pace is easy', () => {
    // 2026-11-04: same 11.9 km at 5:55/km; pace IF 0.78 (Laszlo) and HR IF 0.70 (Emma) are both easy.
    expect(effortBand(0.777, 'run')?.label).toBe('Easy')
    expect(effortBand(0.703, 'run')?.label).toBe('Easy')
    expect(effortBand(0.85, 'run')?.label).toBe('Steady')
    expect(effortBand(0.92, 'swim')?.label).toBe('Tempo')
    expect(effortBand(0.98, 'run')?.label).toBe('Threshold')
  })
})

describe('groupByDay', () => {
  it('groups consecutive days with totals', () => {
    const it = (date: string, ownerId: string, sport: string, sec: number) =>
      ({ date, ownerId, sport, movingTimeSec: sec }) as unknown as ApiFeedItem
    const g = groupByDay([it('2026-11-06', 'a', 'run', 3600), it('2026-11-06', 'b', 'bike', 7200), it('2026-11-05', 'a', 'swim', 1800)])
    expect(g).toHaveLength(2)
    expect(g[0]).toMatchObject({ date: '2026-11-06', people: 2, movingSec: 10800 })
    expect(g[0]!.bySport[0]).toEqual({ sport: 'bike', sec: 7200 })
  })
})

describe('shortHours', () => {
  it('formats', () => {
    expect(shortHours(5 * 3600 + 40 * 60)).toBe('5h40')
    expect(shortHours(2700)).toBe('45m')
    expect(shortHours(7200)).toBe('2h')
    expect(shortHours(0)).toBe('0')
  })
})

describe('clusterTogether', () => {
  const it_ = (workoutId: number, ownerId: string, sport: string, together: Partial<ApiFeedItem['together']> | null = null, movingTimeSec = 3600) =>
    ({
      workoutId,
      ownerId,
      sport,
      movingTimeSec,
      together: together ? { source: 'detected', sharedSessionId: null, partnerIds: [], partnerWorkoutIds: [], togetherSec: 3000, ...together } : null,
    }) as unknown as ApiFeedItem
  const shape = (es: ReturnType<typeof clusterTogether>) => es.map((e) => (e.kind === 'solo' ? e.item.workoutId : e.items.map((x) => x.workoutId)))

  it('merges a detected pair into one together card, in feed order', () => {
    const es = clusterTogether([it_(1, 'a', 'run'), it_(2, 'me', 'run', { partnerWorkoutIds: [3] }), it_(3, 'emma', 'run', { partnerWorkoutIds: [2] })])
    expect(shape(es)).toEqual([1, [2, 3]])
  })
  it('merges a planned shared session by its id', () => {
    const es = clusterTogether([it_(5, 'me', 'bike', { source: 'planned', sharedSessionId: 9 }), it_(6, 'emma', 'bike', { source: 'planned', sharedSessionId: 9 })])
    expect(shape(es)).toEqual([[5, 6]])
  })
  it('keeps one activity per athlete (a duplicate upload stays solo)', () => {
    const es = clusterTogether([
      it_(10, 'emma', 'run', { partnerWorkoutIds: [11, 12] }),
      it_(11, 'me', 'run', { partnerWorkoutIds: [10] }, 5000),
      it_(12, 'me', 'run', { partnerWorkoutIds: [10] }, 4000),
    ])
    expect(shape(es)).toEqual([[10, 11], 12])
  })
  it('leaves a lone partner (other side not in the feed) solo', () => {
    expect(shape(clusterTogether([it_(1, 'emma', 'run', { partnerWorkoutIds: [99] })]))).toEqual([1])
  })
})

describe('buildBlocks', () => {
  const item = (workoutId: number, over: Partial<ApiFeedItem> = {}) =>
    ({ workoutId, ownerId: `o${workoutId}`, sport: 'run', movingTimeSec: 1800, trainingLoad: 30, highlights: [], hasRoute: false, together: null, ...over }) as ApiFeedItem
  it('features stand alone, consecutive routine sessions share one list', () => {
    const b = buildBlocks([item(1), item(2), item(3, { highlights: [{ kind: 'comeback', label: 'First run in 4 weeks' }] }), item(4), item(5, { hasRoute: true })])
    expect(b.map((x) => (x.kind === 'list' ? `list:${x.items.map((i) => i.workoutId).join(',')}` : `${x.kind}`))).toEqual(['list:1,2', 'feature', 'list:4', 'feature'])
  })
  it('streaks alone, and a strength "longest", stay in the list', () => {
    expect(isFeature(item(1, { highlights: [{ kind: 'streak', label: 'Day 24 in a row' }] }))).toBe(false)
    expect(isFeature(item(1, { sport: 'strength', highlights: [{ kind: 'longest', label: 'Longest session in 4 weeks' }] }))).toBe(false)
    expect(isFeature(item(1, { highlights: [{ kind: 'longest', label: 'Longest run in 6 weeks' }] }))).toBe(true)
  })
  it('long or hard sessions are features', () => {
    expect(isFeature(item(1, { movingTimeSec: 80 * 60 }))).toBe(true)
    expect(isFeature(item(1, { trainingLoad: 95 }))).toBe(true)
    expect(isFeature(item(1))).toBe(false)
    expect(isFeature(item(1, { sport: 'strength', movingTimeSec: 90 * 60 }))).toBe(false)
  })
})

describe('activityPhrase', () => {
  it('reads like a sentence', () => {
    expect(activityPhrase({ sport: 'run', distanceM: 11866, movingTimeSec: 4218 })).toEqual({ verb: 'ran', what: '11.9 km' })
    expect(activityPhrase({ sport: 'swim', distanceM: 2750, movingTimeSec: 2880 })).toEqual({ verb: 'swam', what: '2,750 m' })
    expect(activityPhrase({ sport: 'strength', distanceM: null, movingTimeSec: 3660 })).toEqual({ verb: 'lifted for', what: '1h 1m' })
  })
})
