import { describe, expect, it } from 'vitest'
import { buildVolume, effectiveMetric, plannedVolume } from '../../server/services/insights/volume'

const act = (date: string, sport: string, h: number, km: number, load: number) => ({ date, sport, durationSec: h * 3600, distanceM: km * 1000, trainingLoad: load })

describe('buildVolume', () => {
  const today = '2026-11-09' // a Monday
  const acts = [
    act('2026-11-02', 'swim', 1, 3, 40),
    act('2026-11-03', 'bike', 3, 90, 150),
    act('2026-11-04', 'run', 1, 12, 70),
    act('2026-11-05', 'strength', 0.5, 0, 10),
    act('2025-11-04', 'bike', 2, 60, 100),
    act('2025-11-12', 'bike', 2, 60, 100), // after "the same day" a year ago
  ]

  it('never sums km across sports', () => {
    expect(effectiveMetric('distance', 'all')).toBe('time')
    const v = buildVolume({ activities: acts, metric: 'distance', sport: 'all', range: '3m', compare: 'none', todayIso: today })
    expect(v.metric).toBe('time')
    expect(v.sportTotals.bike.km).toBe(90)
    expect(v.sportTotals.swim.km).toBe(3)
  })

  it('stacks time by sport and flags the current week as partial with the plan', () => {
    const v = buildVolume({ activities: acts, metric: 'time', sport: 'all', range: '3m', compare: 'none', todayIso: today, plannedCurrent: 12 })
    const last = v.buckets[v.buckets.length - 1]!
    const prev = v.buckets[v.buckets.length - 2]!
    expect(last.partial).toBe(true)
    expect(last.planned).toBe(12)
    expect(prev.partial).toBe(false)
    expect(prev.bySport).toEqual({ swim: 1, bike: 3, run: 1, other: 0.5 })
    expect(prev.current).toBe(5.5)
  })

  it('clips the comparison period to the same elapsed day', () => {
    const v = buildVolume({ activities: acts, metric: 'load', sport: 'bike', range: '3m', compare: 'year1', todayIso: today })
    expect(v.totals.current).toBe(150)
    expect(v.totals.compare).toBe(100)
  })
})

describe('plannedVolume', () => {
  const s = [
    { scheduledDate: '2026-11-10', type: 'bike', durationMin: 120 },
    { scheduledDate: '2026-11-11', type: 'run', durationMin: 60 },
    { scheduledDate: '2026-11-12', type: 'rest', durationMin: 0 },
  ]
  it('sums planned minutes for the bucket', () => {
    expect(plannedVolume(s, { from: '2026-11-09', to: '2026-11-15', metric: 'time', sport: 'all', loadPerMin: 1 })).toBe(3)
    expect(plannedVolume(s, { from: '2026-11-09', to: '2026-11-15', metric: 'load', sport: 'bike', loadPerMin: 0.8 })).toBe(96)
    expect(plannedVolume(s, { from: '2026-11-16', to: '2026-11-22', metric: 'time', sport: 'all', loadPerMin: 1 })).toBeNull()
  })
})
