import { describe, expect, it } from 'vitest'
import {
  buildVerdict,
  computePeaks,
  computeSplits,
  describeGroups,
  detectWork,
  movingSeconds,
  planCompliance,
  summarizeReps,
  type VerdictInput,
} from '../../server/services/replay/analysis'
import { parseIntervalLaps } from '../../server/services/replay/routes'
import type { LapStats, ReplayLap } from '../../server/services/replay/types'

function stats(p: Partial<LapStats>): LapStats {
  return {
    movingSec: null, elapsedSec: 0, distanceM: null, avgPower: null, np: null, avgHr: null,
    maxHr: null, avgSpeed: null, gapSpeed: null, avgCadence: null, elevDeltaM: null, ...p,
  }
}
function lap(start: number, dur: number, s: Partial<LapStats>, type = 'WORK'): ReplayLap {
  return { start, end: start + dur, type, label: null, distanceM: s.distanceM ?? null, source: 'intervals', stats: stats({ movingSec: dur, elapsedSec: dur, ...s }) }
}
function laps(spec: [number, Partial<LapStats>, string?][]): ReplayLap[] {
  let t = 0
  return spec.map(([dur, s, type]) => {
    const l = lap(t, dur, s, type)
    t += dur
    return l
  })
}

const base: VerdictInput = {
  sport: 'bike', title: '', movingSec: 3600, distanceM: 30000, intensity: 0.7, np: 180, ftp: 240,
  avgSpeed: 8, thresholdSpeed: null, decoupling: 2, variabilityIndex: 1.03, isRace: false, rpe: null,
  zoneSeconds: null, reps: null, structured: false,
}

describe('moving time', () => {
  it('excludes stopped samples and recording gaps', () => {
    const time = [0, 1, 2, 3, 4, 60, 61]
    const vel = [3, 3, 0, 0.2, 3, 3, 3]
    expect(movingSeconds(time, vel)).toEqual([0, 1, 0, 0, 1, 0, 1])
    expect(movingSeconds(time, null)).toEqual([0, 1, 1, 1, 1, 0, 1])
  })

  it('computes km splits on moving pace (a stop does not inflate pace)', () => {
    // 2.2 km at 4 m/s with a 60 s stop at 500 m.
    const time: number[] = []
    const dist: number[] = []
    const vel: number[] = []
    let t = 0
    let d = 0
    while (d < 2200) {
      time.push(t)
      dist.push(d)
      const stopped = d >= 500 && d < 504 && t < 185
      vel.push(stopped ? 0 : 4)
      t += 1
      if (!stopped) d += 4
    }
    const { splits, splitDistM } = computeSplits({ time, distance: dist, velocity: vel, heartrate: null, power: null, cadence: null, altitude: null })
    expect(splitDistM).toBe(1000)
    expect(splits).toHaveLength(3)
    expect(splits[0]!.elapsedSec).toBeGreaterThan(splits[0]!.movingSec! + 50)
    expect(splits[0]!.avgSpeed!).toBeCloseTo(4, 1)
    expect(splits[1]!.avgSpeed!).toBeCloseTo(4, 1)
    expect(splits[2]!.distanceM).toBeGreaterThanOrEqual(100)
  })
})

describe('peaks', () => {
  it('finds best mean power and fastest distance', () => {
    const time = Array.from({ length: 1200 }, (_, i) => i)
    const power = time.map((t) => (t >= 100 && t < 400 ? 300 : 150))
    const p = computePeaks('bike', time, power, null)
    expect(p.power.find((x) => x.secs === 300)?.watts).toBe(300)
    expect(p.power.find((x) => x.secs === 600)?.watts).toBe(225)
    const dist = time.map((t) => (t < 600 ? t * 3 : 1800 + (t - 600) * 4))
    const r = computePeaks('run', time, null, dist)
    expect(r.distance.find((x) => x.meters === 1000)?.secs).toBe(250)
  })
})

describe('work detection', () => {
  it('trusts intervals.icu WORK/RECOVERY labels', () => {
    const l = laps([[600, { avgPower: 150 }, 'RECOVERY'], [600, { avgPower: 250 }], [300, { avgPower: 140 }, 'RECOVERY'], [600, { avgPower: 252 }]])
    expect(detectWork(l, 'bike')).toMatchObject({ work: [1, 3], structured: true, method: 'intervals' })
  })

  it('ignores a few short surges in a long endurance ride', () => {
    const l = laps([[167, { avgPower: 188 }, 'RECOVERY'], [52, { avgPower: 255 }], [2139, { avgPower: 141 }, 'RECOVERY'], [101, { avgPower: 225 }], [4755, { avgPower: 114 }, 'RECOVERY'], [175, { avgPower: 188 }], [496, { avgPower: 147 }, 'RECOVERY']])
    expect(detectWork(l, 'bike').structured).toBe(false)
  })

  it('clusters device laps of a track session', () => {
    const speeds = [2.62, 2.61, 2.65, 3.62, 2.64, 3.63, 2.66, 3.65, 2.71, 2.9]
    const dists = [1000, 1000, 1000, 1000, 200, 1000, 200, 1000, 200, 1000]
    const l = laps(speeds.map((v, i) => [Math.round(dists[i]! / v), { avgSpeed: v, distanceM: dists[i] }]))
    const d = detectWork(l, 'run')
    expect(d.method).toBe('clustered')
    expect(d.work).toEqual([3, 5, 7])
    const reps = summarizeReps(l, d.work, 'run', { ftp: null, thresholdSpeed: 3.5 })!
    expect(describeGroups(reps.groups)).toBe('3×1 km')
    expect(reps.pctThreshold!).toBeCloseTo(1.036, 2)
  })

  it('does not invent structure in a steady auto-lapped run', () => {
    const l = laps(Array.from({ length: 10 }, (_, i) => [380 + i, { avgSpeed: 2.6 + (i % 3) * 0.03, distanceM: 1000 }] as [number, Partial<LapStats>]))
    expect(detectWork(l, 'run').structured).toBe(false)
  })

  it('treats 0 m swim intervals as rest', () => {
    const l = laps([[110, { distanceM: 100, avgSpeed: 0.9 }], [20, { distanceM: 0 }, 'RECOVERY'], [112, { distanceM: 100, avgSpeed: 0.89 }]])
    expect(detectWork(l, 'swim')).toMatchObject({ work: [0, 2], structured: true })
  })

  it('ignores km-split laps', () => {
    const l = laps([[300, {}], [300, {}], [300, {}]]).map((x) => ({ ...x, source: 'splits' as const }))
    expect(detectWork(l, 'run').structured).toBe(false)
  })
})

describe('verdict', () => {
  it('steady endurance ride with good decoupling', () => {
    const v = buildVerdict({ ...base, intensity: 0.68, decoupling: 1.9 })
    expect(v.kind).toBe('endurance')
    expect(v.headline).toBe('Steady Z2 endurance — IF 0.68; decoupling 1.9%, well paced.')
    expect(v.tone).toBe('positive')
  })

  it('long ride that faded', () => {
    const v = buildVerdict({ ...base, movingSec: 131 * 60, intensity: 0.67, decoupling: 11.9 })
    expect(v.kind).toBe('long')
    expect(v.headline).toContain('Long endurance, 2h11')
    expect(v.headline).toContain('faded late (decoupling 11.9%)')
    expect(v.tone).toBe('warn')
  })

  it('structured threshold intervals', () => {
    const l = laps([[600, { avgPower: 150 }, 'RECOVERY'], [600, { avgPower: 236 }], [300, { avgPower: 140 }, 'RECOVERY'], [600, { avgPower: 238 }], [300, { avgPower: 140 }, 'RECOVERY'], [600, { avgPower: 235 }]])
    const d = detectWork(l, 'bike')
    const reps = summarizeReps(l, d.work, 'bike', { ftp: 240, thresholdSpeed: null })
    const v = buildVerdict({ ...base, reps, structured: d.structured })
    expect(v.label).toBe('Threshold intervals')
    expect(v.headline).toBe('3×10′ at 236 W (98% FTP), held steady to the last rep.')
  })

  it('swim set and strength', () => {
    const l = laps([[110, { distanceM: 100, avgSpeed: 0.9 }], [20, { distanceM: 0 }, 'RECOVERY'], [112, { distanceM: 100, avgSpeed: 0.9 }]])
    const d = detectWork(l, 'swim')
    const reps = summarizeReps(l, d.work, 'swim', { ftp: null, thresholdSpeed: 0.833 })
    const v = buildVerdict({ ...base, sport: 'swim', distanceM: 3400, reps, structured: d.structured })
    expect(v.headline).toBe('3.4 km in 2 reps at 1:51/100m (108% of CSS).')
    expect(buildVerdict({ ...base, sport: 'strength', movingSec: 89 * 60, rpe: 6 }).headline).toBe('89 min of strength work at RPE 6.')
  })

  it('steady run without decoupling states its moving pace', () => {
    const v = buildVerdict({ ...base, sport: 'run', intensity: null, decoupling: null, avgSpeed: 1000 / 340, thresholdSpeed: 1000 / 310, zoneSeconds: [1200, 2400, 200, 0, 0] })
    expect(v.headline).toBe('Steady Z2 endurance — 5:40/km moving, 91% of threshold.')
  })

  it('race overrides everything', () => {
    expect(buildVerdict({ ...base, isRace: true }).kind).toBe('race')
  })
})

describe('rep grouping', () => {
  it('groups similar ride reps regardless of order', () => {
    const l = laps([[599, { avgPower: 213 }], [279, { avgPower: 211 }], [304, { avgPower: 219 }], [582, { avgPower: 207 }], [613, { avgPower: 207 }]])
    const reps = summarizeReps(l, [0, 1, 2, 3, 4], 'bike', { ftp: 237, thresholdSpeed: null })!
    expect(describeGroups(reps.groups)).toBe('3×10′, 2×4′30″')
  })
})

describe('plan compliance', () => {
  it('classifies planned vs done', () => {
    expect(planCompliance(90, 131)).toMatchObject({ pct: 146, phrase: 'over plan' })
    expect(planCompliance(60, 63)).toMatchObject({ pct: 105, tone: 'positive' })
    expect(planCompliance(60, 30)?.phrase).toBe('cut short')
    expect(planCompliance(null, 30)).toBeNull()
  })
})

describe('interval stats', () => {
  it('derives moving pace from intervals.icu fields', () => {
    const [l] = parseIntervalLaps(
      [
        { start_time: 0, end_time: 400, moving_time: 380, elapsed_time: 400, distance: 1000, average_heartrate: 160, average_watts: 0 },
        { start_time: 400, end_time: 500, distance: 0 },
      ],
      0,
    )
    expect(l!.stats!.avgSpeed).toBeCloseTo(1000 / 380, 5)
    expect(l!.stats!.elapsedSec).toBe(400)
    expect(l!.stats!.avgPower).toBeNull()
  })
})

describe('computeMaxima / timeInPaceZones', () => {
  it('takes 1 s max power and 3 s max cadence/speed, ignoring single spikes in cadence and speed', async () => {
    const { computeMaxima } = await import('~~/server/services/replay/analysis')
    const m = computeMaxima({ power: [100, 800, 120, 130], cadence: [80, 200, 82, 84, 86], velocity: [5, 30, 5, 6, 6, 6] })
    expect(m.power).toBe(800)
    expect(m.cadence).toBe(84) // the 200 spike never survives a 3-sample median
    expect(m.speed).toBe(6)
  })

  it('bins moving seconds into the app pace bands', async () => {
    const { timeInPaceZones } = await import('~~/server/services/replay/analysis')
    const { derivePaceZones } = await import('~~/shared/schemas/zones')
    const bands = derivePaceZones(300)! // threshold 5:00/km
    const time = Array.from({ length: 11 }, (_, i) => i)
    // 5 s at 6:40/km (Z1, slower than 1.29×), 5 s at 5:05/km (Z4: 4:57–5:18)
    const v = [2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 1000 / 305, 1000 / 305, 1000 / 305, 1000 / 305, 1000 / 305]
    const secs = timeInPaceZones(time, v, bands)
    expect(secs).toEqual([5, 0, 0, 5, 0])
  })

  it('bins moving seconds into the app HR bands, skipping stopped samples', async () => {
    const { timeInHrZones } = await import('~~/server/services/replay/analysis')
    const { deriveHrZones } = await import('~~/shared/schemas/zones')
    const bands = deriveHrZones(192, { hrZone1Bpm: 138, hrZone2Bpm: 153, hrZone3Bpm: 160, hrZone4Bpm: 172 })!
    const time = [0, 1, 2, 3, 4, 5, 6]
    const hr = [120, 120, 145, 145, 175, 175, 175]
    const v = [3, 3, 3, 3, 3, 0, 3] // stopped at sample 5
    expect(timeInHrZones(time, hr, v, bands)).toEqual([1, 2, 0, 0, 2])
    expect(timeInHrZones(time, hr, null, bands)).toEqual([1, 2, 0, 0, 3])
  })
})
