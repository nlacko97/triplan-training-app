import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { exportActivityToSummary, exportBiometricsToThresholds, exportHealthStatusToHrv, exportSleepToRaw, exportUdsToSummary, fitFileHeader, garminTimestamp, mergeExportDay } from '../../shared/garminExport'
import { activityLoadFields, activityLocalDate, normalizeGarminDay } from '../../server/services/garmin/normalize'

// Pool swim from a real export (Nov 2025), trimmed.
const swim = {
  activityId: 21069562775,
  name: 'Pool Swim',
  activityType: 'lap_swimming',
  startTimeGmt: 1763902977000,
  startTimeLocal: 1763910177000,
  duration: 1618923.9501953125,
  movingDuration: 1618923.9501953125,
  elapsedDuration: 2110448.974609375,
  distance: 125000,
  avgSpeed: 0.0772000014781952,
  avgHr: 139,
  maxHr: 154,
  poolLength: 5000,
  hrTimeInZone_2: 519006,
  eventTypeId: 9,
}

describe('exportActivityToSummary', () => {
  const s = exportActivityToSummary(swim)!

  it('converts units to the Personal API shape', () => {
    expect(s.activityType).toEqual({ typeKey: 'lap_swimming' })
    expect(s.duration).toBeCloseTo(1618.92, 1)
    expect(s.elapsedDuration).toBeCloseTo(2110.45, 1)
    expect(s.distance).toBe(1250)
    expect(s.averageSpeed).toBeCloseTo(0.772, 3)
    expect(s.averageHR).toBe(139)
    expect(s.hrTimeInZone_2).toBeCloseTo(519, 0)
  })

  it('formats start times like the API (GMT and local)', () => {
    expect(s.startTimeGMT).toBe('2025-11-23 13:02:57')
    expect(s.startTimeLocal).toBe('2025-11-23 15:02:57')
  })

  it('feeds the existing readers unchanged', () => {
    expect(activityLocalDate(s)).toBe('2025-11-23')
    const f = activityLoadFields(s)
    expect(f.movingSec).toBeCloseTo(1618.92, 1)
    expect(f.distanceM).toBe(1250)
    expect(f.avgSpeedMs).toBeCloseTo(0.772, 3)
    expect(f.avgHr).toBe(139)
  })

  it('marks multisport parents and legs', () => {
    expect(exportActivityToSummary({ ...swim, parent: true })!.isParent).toBe(true)
    expect(exportActivityToSummary({ ...swim, parentId: 5 })!.parentId).toBe(5)
  })

  it('rejects entries without an id or start', () => {
    expect(exportActivityToSummary({ name: 'x' })).toBeNull()
  })

  it('garminTimestamp reads UTC', () => {
    expect(garminTimestamp(0)).toBe('1970-01-01 00:00:00')
  })
})

describe('wellness mapping', () => {
  it('maps a UDS day and a sleep night through normalizeGarminDay', () => {
    const uds = {
      calendarDate: '2025-08-21',
      totalSteps: 4914,
      restingHeartRate: 52,
      minHeartRate: 44,
      maxHeartRate: 171,
      moderateIntensityMinutes: 11,
      vigorousIntensityMinutes: 36,
      respiration: { avgWakingRespirationValue: 13, lowestRespirationValue: 6, highestRespirationValue: 21 },
      allDayStress: { aggregatorList: [{ type: 'TOTAL', averageStressLevel: 29, maxStressLevel: 95, highDuration: 3840, restDuration: 41940, totalDuration: 85680 }] },
      bodyBattery: {
        chargedValue: 61,
        drainedValue: 71,
        bodyBatteryStatList: [
          { bodyBatteryStatType: 'HIGHEST', statsValue: 97 },
          { bodyBatteryStatType: 'LOWEST', statsValue: 26 },
          { bodyBatteryStatType: 'ENDOFDAY', statsValue: 26 },
        ],
      },
    }
    const sleep = { calendarDate: '2025-08-21', deepSleepSeconds: 3900, lightSleepSeconds: 17760, remSleepSeconds: 3720, awakeSleepSeconds: 360, awakeCount: 0, averageRespiration: 12.5, sleepScores: { overallScore: 77 } }
    const day = normalizeGarminDay('2025-08-21', { summary: exportUdsToSummary(uds), sleep: exportSleepToRaw(sleep) })
    expect(day.restingHr).toBe(52)
    expect(day.steps).toBe(4914)
    expect(day.bodyBattery).toMatchObject({ max: 97, min: 26, end: 26, charged: 61, drained: 71 })
    expect(day.stress?.avg).toBe(29)
    expect(day.stress?.highPct).toBeCloseTo(4.5, 1)
    expect(day.respiration?.avg).toBe(13)
    expect(day.intensityMinutes).toEqual({ moderate: 11, vigorous: 36 })
    expect(day.sleep?.durationSec).toBe(25380)
    expect(day.sleep?.score).toBe(77)
    expect(day.hrv).toBeNull()
  })
})

describe('fitFileHeader', () => {
  it('reads file_id type and time_created from a real activity file', () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, 'fixtures/garmin-export-head.fit')))
    const h = fitFileHeader(bytes)
    expect(h?.type).toBe(4)
    expect(new Date(h!.timeCreatedMs!).toISOString()).toBe('2024-10-15T14:36:28.000Z')
  })

  it('rejects non-FIT bytes', () => {
    expect(fitFileHeader(new Uint8Array(64))).toBeNull()
    expect(fitFileHeader(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})

describe('export wellness parts', () => {
  const uds = { calendarDate: '2026-11-03', restingHeartRate: 47, currentDayRestingHeartRate: 45, minHeartRate: 39, maxHeartRate: 155, totalSteps: 2339 }
  const sleep = { calendarDate: '2026-11-03', deepSleepSeconds: 4860, lightSleepSeconds: 15660, remSleepSeconds: 3660, sleepScores: { overallScore: 80 } }
  const health = {
    calendarDate: '2026-11-03',
    metrics: [
      { type: 'HRV', value: 101.0, baselineUpperLimit: 98.0, baselineLowerLimit: 42.0, status: 'ABOVE' },
      { type: 'HR', value: 45.0 },
    ],
  }

  it("uses the day's resting HR, not Garmin's 7-day average", () => {
    expect(normalizeGarminDay('2026-11-03', { summary: exportUdsToSummary(uds) }).restingHr).toBe(45)
    const old = { ...uds, currentDayRestingHeartRate: undefined }
    expect(normalizeGarminDay('2026-11-03', { summary: exportUdsToSummary(old) }).restingHr).toBe(47)
  })

  it('reads overnight HRV from health status, without its wide range as a band', () => {
    expect(exportHealthStatusToHrv(health)).toEqual({ calendarDate: '2026-11-03', lastNightAvg: 101 })
    expect(exportHealthStatusToHrv({ calendarDate: '2026-11-03', metrics: [{ type: 'HRV' }] })).toBeNull()
  })

  it('merges a day that arrives in separate batches', () => {
    const first = mergeExportDay(null, { uds })
    const second = mergeExportDay(first, { sleep })
    const third = mergeExportDay(second, { health })
    const day = normalizeGarminDay('2026-11-03', third)
    expect(day.restingHr).toBe(45)
    expect(day.sleep?.score).toBe(80)
    expect(day.sleep?.durationSec).toBe(24180)
    expect(day.hrv?.lastNightAvg).toBe(101)
  })
})

describe('exportBiometricsToThresholds', () => {
  const at = (calendarDate: string, rest: Record<string, unknown>) => ({ metaData: { calendarDate }, ...rest })

  it('dates each change, keeps the last of a day, drops junk and repeats', () => {
    const out = exportBiometricsToThresholds([
      at('2024-10-15T08:00:00.0', { lactateThresholdHearRate: 46 }), // placeholder on new accounts
      at('2024-12-28T10:00:00.0', { lactateThresholdHearRate: 179, lactateThresholdSpeed: 0.3246 }),
      at('2025-02-01T10:00:00.0', { functionalThresholdPower: 390, sportId: 1 }), // running power
      at('2025-02-01T11:00:00.0', { functionalThresholdPower: 208, sportId: 2 }),
      at('2025-03-02T09:00:00.0', { lactateThresholdHearRate: 179 }), // no change
      at('2026-05-20T09:00:00.0', { functionalThresholdPower: 222, sportId: 2 }),
      at('2026-05-20T18:00:00.0', { functionalThresholdPower: 254, sportId: 2 }),
      at('2026-10-31T11:37:53.66', { lactateThresholdHearRate: 172, lactateThresholdSpeed: 0.37222118 }),
    ])
    expect(out).toEqual([
      { date: '2024-12-28', values: { runThresholdSecPerKm: 308, lthr: { default: 179 } } },
      { date: '2025-02-01', values: { ftpWatts: 208 } },
      { date: '2026-05-20', values: { ftpWatts: 254 } },
      { date: '2026-10-31', values: { runThresholdSecPerKm: 269, lthr: { default: 172 } } },
    ])
  })
})

