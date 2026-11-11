import { describe, it, expect } from 'vitest'
import {
  MAX_STATS,
  defaultStatKeys,
  largestFitting,
  statColumns,
  statMaxPx,
  intensityProfile,
  postcardFilename,
  postcardStats,
  profilePath,
  structureBars,
  toggleStat,
} from '../../app/components/postcard/format'
import type { ActivityDetail, ReplayLap } from '../../server/services/replay/types'

function act(over: Partial<ActivityDetail>): ActivityDetail {
  return {
    id: 1,
    externalId: 'i1',
    sport: 'run',
    title: 'Track',
    date: '2026-11-07',
    movingTimeSec: 3000,
    durationSec: 3000,
    distanceM: 10000,
    ...over,
  } as ActivityDetail
}

function lap(start: number, end: number, avgSpeed: number): ReplayLap {
  return {
    start,
    end,
    type: 'WORK',
    label: null,
    distanceM: null,
    source: 'intervals',
    stats: { movingSec: end - start, elapsedSec: end - start, distanceM: null, avgPower: null, np: null, avgHr: null, maxHr: null, avgSpeed, gapSpeed: null, avgCadence: null, elevDeltaM: null },
  }
}

describe('postcard stats', () => {
  it('leads with distance and pace for a run', () => {
    const s = postcardStats(act({}), null)
    expect(defaultStatKeys(s)).toEqual(['dist', 'pace'])
    expect(s.find((x) => x.key === 'pace')).toMatchObject({ value: '5:00', unit: '/km' })
    expect(s.find((x) => x.key === 'dist')).toMatchObject({ value: '10.0', unit: 'km' })
  })

  it('leads with distance and normalized power for a ride', () => {
    const s = postcardStats(act({ sport: 'bike', distanceM: 79000, movingTimeSec: 10800, weightedAvgPower: 171.4, elevationGainM: 640 }), null)
    expect(defaultStatKeys(s)).toEqual(['dist', 'np'])
    expect(s.find((x) => x.key === 'np')!.value).toBe('171')
    expect(s.find((x) => x.key === 'elev')!.value).toBe('640')
  })

  it('shows a swim against CSS', () => {
    const s = postcardStats(act({ sport: 'swim', distanceM: 2500, movingTimeSec: 2750 }), { thresholdSpeed: 100 / 113 })
    expect(s.find((x) => x.key === 'pace')!.value).toBe('1:50')
    expect(s.find((x) => x.key === 'css')!.value).toBe('−3 s')
  })

  it('keeps up to six picked numbers in tap order, oldest dropped first', () => {
    expect(MAX_STATS).toBe(6)
    expect(toggleStat(['dist', 'pace'], 'time')).toEqual(['dist', 'pace', 'time'])
    expect(toggleStat(['a', 'b', 'c', 'd', 'e', 'f'], 'g')).toEqual(['b', 'c', 'd', 'e', 'f', 'g'])
    expect(toggleStat(['dist', 'pace'], 'dist')).toEqual(['pace'])
    expect(toggleStat(['dist', 'pace'], 'time', 2)).toEqual(['pace', 'time'])
  })

  it('offers more than the default numbers, each with a short label and no duplicates', () => {
    const s = postcardStats(
      act({ sport: 'bike', distanceM: 79000, movingTimeSec: 10800, elapsedTimeSec: 11400, weightedAvgPower: 171, avgPower: 150, intensity: 0.72, maxHr: 170, avgHr: 135, calories: 1900, avgTempC: -2, trainingLoad: 160 }),
      null,
    )
    const keys = s.map((x) => x.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys).toEqual(expect.arrayContaining(['np', 'ap', 'if', 'kj', 'maxhr', 'kcal', 'temp', 'elapsed']))
    expect(s.every((x) => x.short.length <= 8)).toBe(true)
    expect(s.find((x) => x.key === 'kj')!.value).toBe('1,620')
    expect(s.find((x) => x.key === 'temp')!.value).toBe('−2')
  })
})

describe('postcard structure', () => {
  it('draws one bar per lap with work laps marked', () => {
    const laps = [lap(0, 600, 3), lap(600, 840, 4.4), lap(840, 960, 2.5), lap(960, 1200, 4.5), lap(1200, 1800, 3)]
    const bars = structureBars(laps, new Set([1, 3]), 'run', { ftp: null, thresholdSpeed: 4 })!
    expect(bars).toHaveLength(5)
    expect(bars[0]!.x0).toBe(0)
    expect(bars.at(-1)!.x1).toBe(1)
    expect(bars[3]!.h).toBeCloseTo(1)
    expect(bars[2]!.h).toBeCloseTo(0.18)
    expect(bars.filter((b) => b.work)).toHaveLength(2)
  })

  it('has no bars without work laps', () => {
    expect(structureBars([lap(0, 1, 3), lap(1, 2, 3), lap(2, 3, 3)], new Set(), 'run', { ftp: null, thresholdSpeed: null })).toBeNull()
  })

  it('profiles a stream between its 5th and 95th percentile', () => {
    const series = Array.from({ length: 960 }, (_, i) => (i < 480 ? 150 : 250))
    const p = intensityProfile(series, 96, 0)!
    expect(p).toHaveLength(96)
    expect(p[0]).toBe(0)
    expect(p.at(-1)).toBe(1)
    expect(profilePath(p, 100, 50).startsWith('M0,50')).toBe(true)
    expect(intensityProfile([1, 2, 3], 96)).toBeNull()
  })
})

describe('postcard layout', () => {
  it('lays numbers out as 1–3 in a row, 2×2, then rows of three', () => {
    expect([1, 2, 3, 4, 5, 6].map(statColumns)).toEqual([1, 2, 3, 2, 3, 3])
  })

  it('starts smaller as more numbers share the card', () => {
    const story = [1, 2, 3, 4, 6].map((n) => statMaxPx('story', n))
    expect(story[0]).toBeGreaterThan(story[1]!)
    expect(story[1]).toBeGreaterThan(story[3]!)
    expect(statMaxPx('portrait', 2)).toBeLessThan(statMaxPx('story', 2))
  })

  it('finds the largest size that fits', () => {
    expect(largestFitting(150, 36, (px) => px <= 97)).toBe(97)
    expect(largestFitting(150, 36, () => true)).toBe(150)
    expect(largestFitting(150, 36, () => false)).toBe(36)
  })
})

describe('postcard filename', () => {
  it('slugs the title and dates it', () => {
    expect(postcardFilename('Track with Emma: 3×(2×400 + 600)', '2026-11-07T08:00:00')).toBe('track-with-emma-32400-600-2026-11-07.png')
    expect(postcardFilename('???', '2026-11-07')).toBe('session-2026-11-07.png')
  })
})
