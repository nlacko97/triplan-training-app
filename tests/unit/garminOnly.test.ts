import { describe, it, expect } from 'vitest'
import { parseWorkout } from '~~/shared/workout/parse'
import { describeTarget, resolveWorkout, sportSettingsFromThresholds } from '~~/shared/workout/resolve'
import { deriveHrZones, derivePaceZones, derivePowerZones } from '~~/shared/schemas/zones'
import { pickTimezone } from '../../server/utils/athlete-tz'
import { activityBests, bestTimeForDistance, BESTS_VERSION } from '../../server/services/garmin/bests'
import { poolDistance, type FitStreams } from '../../server/services/garmin/streams'
import { restsFromStreams } from '../../server/services/coachTools/swimSets'
import { paceCurvesFromBests, powerCurvesFromBests } from '../../server/services/records/streamCurves'

describe('pickTimezone', () => {
  it('takes the first valid zone: intervals → Garmin → user → UTC', () => {
    expect(pickTimezone('Europe/Bucharest', 'Europe/Athens', 'UTC')).toBe('Europe/Bucharest')
    expect(pickTimezone(null, 'Europe/Athens', 'UTC')).toBe('Europe/Athens')
    expect(pickTimezone(undefined, 'Not/AZone', 'Europe/Paris')).toBe('Europe/Paris')
    expect(pickTimezone(null, null, null)).toBe('UTC')
  })
})

describe('sportSettingsFromThresholds (Garmin-only athletes)', () => {
  const hrZones = deriveHrZones(192, { hrZone1Bpm: 138, hrZone2Bpm: 153, hrZone3Bpm: 160, hrZone4Bpm: 172 })
  const base = { lthr: 172, maxHr: 192, restingHr: 45, hrZones }

  it('encodes bike FTP and power zones as % of FTP', () => {
    const s = sportSettingsFromThresholds('bike', { ...base, ftp: 237, powerZones: derivePowerZones(237) })
    expect(s.ftp).toBe(237)
    expect(s.powerZones).toEqual([55, 75, 90, 105, 120, 150, 999])
    expect(s.powerZoneNames?.[1]).toBe('Endurance')
    expect(s.hrZones).toEqual([138, 153, 160, 172, 192])
    expect(s.thresholdPace).toBeNull()
    expect(describeTarget('power', { units: 'power_zone', value: 2 }, s)).toContain('W')
  })

  it('encodes run threshold pace as speed and pace zones as % of threshold speed', () => {
    const s = sportSettingsFromThresholds('run', {
      ...base,
      thresholdSecs: 286,
      paceZones: derivePaceZones(286),
      paceZonesThresholdSecs: 286,
    })
    expect(s.thresholdPace).toBeCloseTo(1000 / 286, 6)
    expect(s.paceUnits).toBe('MINS_KM')
    expect(s.paceZones).toEqual([77.5, 87.7, 94.4, 101.1, 999])
    const r = resolveWorkout(parseWorkout('- 20m Z2 Pace\n- 10m Z1 HR', { sport: 'run' }).doc, 'run', s)
    expect(r.missing).toEqual([])
    expect(r.totals.distance).toBeGreaterThan(0)
  })

  it('uses CSS for swims and falls back to defaults without zone lists', () => {
    const s = sportSettingsFromThresholds('swim', { lthr: null, thresholdSecs: 113 })
    expect(s.thresholdPace).toBeCloseTo(100 / 113, 6)
    expect(s.paceUnits).toBe('SECS_100M')
    expect(s.paceZones).toBeUndefined()
    expect(s.hrZones).toBeUndefined()
  })
})

describe('Garmin best efforts', () => {
  it('finds the fastest window over a distance, interpolating the end', () => {
    // 0–1000 m at 5:00/km, then 1000 m at 4:00/km.
    const time = [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1080, 1160, 1240, 1320, 1400, 1480, 1560, 1640, 1720, 1800]
    const dist = time.map((t) => (t <= 1000 ? t : 1000 + ((t - 1000) / 80) * 100))
    expect(bestTimeForDistance(time, dist, 1000)).toBeCloseTo(800, 6)
    expect(bestTimeForDistance(time, dist, 500)).toBeCloseTo(400, 6)
    expect(bestTimeForDistance(time, dist, 5000)).toBeNull()
  })

  it('stores power bests for rides and pace bests for runs', () => {
    const n = 1300
    const time = Array.from({ length: n }, (_, i) => i)
    const ride = {
      ...emptyStreams(time),
      power: time.map((t) => (t >= 100 && t < 400 ? 300 : 150)),
    }
    const b = activityBests(ride, 'bike')
    expect(b.v).toBe(BESTS_VERSION)
    expect(b.power?.['300']).toBe(300)
    expect(b.power?.['5']).toBe(300)
    expect(b.pace).toBeUndefined()
    const run = { ...emptyStreams(time), distance: time.map((t) => t * 3) }
    expect(activityBests(run, 'run').pace?.['1000']).toBeCloseTo(333.3, 1)
  })

  it('builds a pool-swim distance stream from the active lengths (rests stay flat)', () => {
    const time = Array.from({ length: 140 }, (_, i) => i)
    const s = { ...emptyStreams(time), poolLengthM: 50, activeLengths: [[0, 50], [50, 100], [120, 140]] as Array<[number, number]> }
    const d = poolDistance(s)!
    expect(d[25]).toBe(25)
    expect(d[100]).toBe(100)
    expect(d[110]).toBe(100)
    expect(d[130]).toBe(125)
    expect(restsFromStreams(time, d as number[], 50).get(2)).toBe(20)
    expect(poolDistance({ ...s, distance: time.map(() => 1) })).toBeNull()
  })
})

describe('stream curves for the PR wall', () => {
  const acts = [
    { externalId: 'g1', date: '2026-03-01', name: 'A', values: { '300': 280, '1200': 240 } },
    { externalId: 'g2', date: '2026-09-01', name: 'B', values: { '300': 270, '1200': 250 } },
  ]
  it('picks each window’s best per curve id', () => {
    const r = powerCurvesFromBests(acts, ['all', 'r.2026-07-01.2026-09-30'], [300, 1200, 3600])
    const all = r.list.find((c) => c.id === 'all')!
    expect(all.secs).toEqual([300, 1200])
    expect(all.values).toEqual([280, 250])
    expect(all.activity_id).toEqual(['g1', 'g2'])
    const q3 = r.list.find((c) => c.id === 'r.2026-07-01.2026-09-30')!
    expect(q3.values).toEqual([270, 250])
    expect(r.activities.g1?.name).toBe('A')
  })
  it('takes the lowest time for pace curves and drops empty ranges', () => {
    const r = paceCurvesFromBests(
      [{ externalId: 'g3', date: '2026-05-01', name: null, values: { '1000': 240 } }, { externalId: 'g4', date: '2026-05-02', name: null, values: { '1000': 250 } }],
      ['all', 'r.2025-01-01.2025-03-31'],
      [1000],
    )
    expect(r.list).toHaveLength(1)
    expect(r.list[0]!.values).toEqual([240])
  })
})

function emptyStreams(time: number[]): FitStreams {
  const nulls = time.map(() => null)
  return {
    startMs: 0,
    time,
    speed: nulls,
    altitude: nulls,
    distance: nulls,
    cadence: nulls,
    lat: nulls,
    lng: nulls,
    activeLengths: [],
    timerWindows: [],
    poolLengthM: null,
  }
}
