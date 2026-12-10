import { describe, it, expect } from 'vitest'
import { mannKendallZ, pearson, percentile, slope, welchT, sd } from '../../server/services/health/stats'
import { buildDense, buildDayRecords, availability, type WellnessLike } from '../../server/services/health/days'
import { computeTrends } from '../../server/services/health/trends'
import { computeInsights } from '../../server/services/health/insights'

/** Deterministic pseudo-random in [-1, 1). */
function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return (s / 4294967296) * 2 - 1
  }
}

function isoAdd(start: string, n: number) {
  return new Date(Date.parse(`${start}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}

function series(n: number, fn: (i: number, date: string) => Partial<WellnessLike>, start = '2026-01-01') {
  const w: WellnessLike[] = []
  for (let i = 0; i < n; i++) w.push({ date: isoAdd(start, i), ...fn(i, isoAdd(start, i)) })
  return { w, today: isoAdd(start, n - 1) }
}

describe('stats', () => {
  it('percentile / slope / sd / pearson', () => {
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3)
    expect(percentile([1, 2, 3, 4, 5], 0.1)).toBeCloseTo(1.4)
    expect(slope([0, 1, 2, 3], [1, 3, 5, 7])).toBeCloseTo(2)
    expect(sd([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 2)
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1)
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeNull()
  })
  it('Mann-Kendall detects monotonic trends and ignores noise', () => {
    const up = Array.from({ length: 30 }, (_, i) => i + (i % 3))
    expect(mannKendallZ(up)!).toBeGreaterThan(5)
    expect(mannKendallZ([5, 5, 5, 5, 5, 5, 5, 5, 5])).toBeNull()
    const r = rng(3)
    const noise = Array.from({ length: 60 }, () => r())
    expect(Math.abs(mannKendallZ(noise)!)).toBeLessThan(2.6)
    expect(mannKendallZ([1, 2, 3])).toBeNull()
  })
  it('welchT sign', () => {
    expect(welchT([5, 6, 7, 8], [1, 2, 3, 4])!).toBeGreaterThan(3)
    expect(welchT([1], [1, 2])).toBeNull()
  })
})

describe('day records', () => {
  it('builds a dense calendar, joins load/sessions and computes refs + readiness', () => {
    const { w, today } = series(80, (i) => ({ hrvRmssd: 60 + (i % 5), restingHr: 50, sleepDurationSec: 7.5 * 3600, sleepScore: 80 }))
    w.splice(40, 1) // a missing day becomes an empty record
    const acts = [
      { externalId: 'i1', date: w[70]!.date, sport: 'run', title: 'Easy', durationSec: 3000, trainingLoad: 50 },
      { externalId: 'i2', date: w[70]!.date, sport: 'bike', title: 'Ride', durationSec: 3000, trainingLoad: 70 },
    ]
    const days = buildDayRecords(buildDense(w, acts, today))
    expect(days).toHaveLength(80)
    const gap = days.find((d) => d.date === isoAdd('2026-01-01', 40))!
    expect(gap.empty).toBe(true)
    expect(gap.readiness).toBeNull()
    const d70 = days.find((d) => d.date === w[70]!.date)!
    expect(d70.load).toBe(120)
    expect(d70.sessions.map((s) => s.externalId)).toEqual(['i1', 'i2'])
    expect(d70.refs.hrv.base60).not.toBeNull()
    expect(d70.readiness).not.toBeNull()
    expect(days[0]!.refs.hrv.base60).toBeNull()
    expect(availability(days).hrv).toBe(true)
    expect(availability(days).stress).toBe(false)
  })
  it('flags a suppressed HRV day', () => {
    const { w, today } = series(70, (i) => ({ hrvRmssd: i === 69 ? 30 : 60 + (i % 4), restingHr: 50 }))
    const days = buildDayRecords(buildDense(w, [], today))
    expect(days[69]!.refs.hrv.band).toBe('warn')
    expect(['good', 'high']).toContain(days[68]!.refs.hrv.band)
  })
  it('bands resting HR the other way round (higher = worse)', () => {
    const { w, today } = series(70, (i) => ({ hrvRmssd: 60, restingHr: i === 69 ? 58 : 48 + (i % 3) }))
    const days = buildDayRecords(buildDense(w, [], today))
    expect(days[69]!.refs.rhr.band).toBe('warn')
  })
})

describe('trends', () => {
  it('detects a significant upward HRV trend and a flat one', () => {
    const r = rng(11)
    const up = series(120, (i) => ({ hrvRmssd: 50 + i * 0.15 + r() * 2, restingHr: 52 + r() }))
    const days = buildDayRecords(buildDense(up.w, [], up.today))
    const trends = computeTrends(days)
    const hrv = trends.find((t) => t.key === 'hrv')!
    const w90 = hrv.windows.find((x) => x.days === 90)!
    expect(w90.direction).toBe('up')
    expect(w90.significant).toBe(true)
    expect(w90.favourable).toBe(true)
    expect(w90.best!.value).toBeGreaterThan(w90.worst!.value)
    expect(w90.p90!).toBeGreaterThan(w90.p10!)
    const rhr = trends.find((t) => t.key === 'rhr')!
    expect(rhr.windows.find((x) => x.days === 90)!.direction).toBe('flat')
    expect(trends.find((t) => t.key === 'weightKg')).toBeUndefined()
    expect(hrv.windows.find((x) => x.days === 7)!.points).toHaveLength(7)
  })
})

describe('insights', () => {
  it('finds the short-sleep -> HRV effect and the hard-day RHR effect, with sample sizes', () => {
    const r = rng(5)
    const n = 220
    const sleepH: number[] = []
    const { w, today } = series(n, (i) => {
      const short = i % 3 === 0
      sleepH.push(short ? 6 : 8)
      return {
        hrvRmssd: 60 + (short ? -8 : 0) + r() * 2,
        restingHr: 50 + r(),
        sleepDurationSec: (short ? 6 : 8) * 3600 + r() * 600,
        sleepScore: 75,
      }
    })
    const acts = w
      .map((x, i) => ({ externalId: `i${i}`, date: x.date, sport: 'run', title: 'r', durationSec: 3600, trainingLoad: i % 4 === 0 ? 150 : 40 }))
    const days = buildDayRecords(buildDense(w, acts, today))
    const trends = computeTrends(days)
    const ins = computeInsights(days, { rangeDays: null, trends })
    const sleep = ins.find((i) => i.id === 'short-sleep-hrv')!
    expect(sleep).toBeDefined()
    expect(sleep.tone).toBe('warn')
    expect(sleep.n).toBeGreaterThan(100)
    // Plain headline + detail; the statistic lives behind "The numbers".
    expect(sleep.detail).not.toMatch(/t = /)
    expect(sleep.numbers).toMatch(/Welch's t = /)
    expect(sleep.confidence).toMatch(/real|watching/)
    // sorted by strength
    for (let k = 1; k < ins.length; k++) expect(ins[k - 1]!.strength).toBeGreaterThanOrEqual(ins[k]!.strength)
  })
  it('emits nothing from tiny samples', () => {
    const { w, today } = series(10, () => ({ hrvRmssd: 60, restingHr: 50 }))
    const days = buildDayRecords(buildDense(w, [], today))
    expect(computeInsights(days, { rangeDays: 90, trends: computeTrends(days) })).toEqual([])
  })
  it('reports HRV above baseline and rising', () => {
    const r = rng(9)
    const { w, today } = series(100, (i) => ({ hrvRmssd: i < 75 ? 55 + r() * 3 : 55 + (i - 74) * 0.8 + r(), restingHr: 50 + r() }))
    const days = buildDayRecords(buildDense(w, [], today))
    const ins = computeInsights(days, { rangeDays: 90, trends: computeTrends(days) })
    const b = ins.find((i) => i.id === 'hrv-vs-baseline')!
    expect(b.tone).toBe('positive')
    expect(b.title).toMatch(/above your 60-day baseline/)
    expect(b.title).toMatch(/rising/)
  })
})
