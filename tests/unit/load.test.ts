import { describe, it, expect } from 'vitest'
import zlib from 'node:zlib'
import {
  computeLoad,
  normalizedPower,
  trimp,
  trimpPerHourAtLthr,
  type LoadStreams,
  type LoadThresholds,
} from '../../shared/load'
import { garminSport, loadSport, normalizeGarminDay } from '../../server/services/garmin/normalize'
import { unzipEntries, isZip } from '../../server/utils/unzip'

const hrTh: LoadThresholds = { lthr: 172, restingHr: 51, maxHr: 192, sex: 'male' }

function steady(sec: number, values: { hr?: number; power?: number }, step = 1): LoadStreams {
  const time = Array.from({ length: Math.floor(sec / step) + 1 }, (_, i) => i * step)
  return {
    time,
    hr: values.hr !== undefined ? time.map(() => values.hr!) : undefined,
    power: values.power !== undefined ? time.map(() => values.power!) : undefined,
  }
}

describe('power load', () => {
  it('one hour at FTP is 100', () => {
    const r = computeLoad({ sport: 'bike', movingSec: 3600, normalizedPowerW: 250, thresholds: { ftpWatts: 250 } })
    expect(r.loadType).toBe('power')
    expect(r.load).toBe(100)
    expect(r.intensity).toBe(1)
  })
  it('matches intervals on a real ride (NP 178, FTP 237, 7337 s moving → 115)', () => {
    const r = computeLoad({ sport: 'bike', movingSec: 7337, normalizedPowerW: 178, thresholds: { ftpWatts: 237 } })
    expect(r.load).toBe(115)
  })
  it('computes NP from the power stream when the device gave none', () => {
    expect(normalizedPower(steady(600, { power: 200 }))).toBeCloseTo(200, 5)
    // 50/50 alternating 100/300 W in 60 s blocks → NP above the 200 W mean.
    const time = Array.from({ length: 1201 }, (_, i) => i)
    const power = time.map((t) => (Math.floor(t / 60) % 2 ? 300 : 100))
    expect(normalizedPower({ time, power })!).toBeGreaterThan(220)
  })
  it('falls back to HR without an FTP', () => {
    const r = computeLoad({ sport: 'bike', movingSec: 3600, normalizedPowerW: 200, streams: steady(3600, { hr: 172 }), thresholds: hrTh })
    expect(r.loadType).toBe('hr')
  })
})

describe('pace load', () => {
  it('one hour at threshold pace is 100 and prefers grade-adjusted speed', () => {
    const r = computeLoad({
      sport: 'run',
      movingSec: 3600,
      gradeAdjustedSpeedMs: 1000 / 286,
      avgSpeedMs: 2,
      thresholds: { runThresholdSecPerKm: 286 },
    })
    expect(r.loadType).toBe('pace')
    expect(r.load).toBe(100)
  })
  it('matches intervals on a real run (GAP 2.7756 m/s, threshold 3.1546 m/s, 2193 s → 47)', () => {
    const r = computeLoad({ sport: 'run', movingSec: 2193, gradeAdjustedSpeedMs: 2.7756, thresholds: { runThresholdSecPerKm: 1000 / 3.1545742 } })
    expect(r.load).toBe(47)
  })
  it('swims use distance over moving time vs CSS, but HR is preferred when present', () => {
    const r = computeLoad({
      sport: 'swim',
      movingSec: 2000,
      distanceM: 2000,
      streams: steady(2000, { hr: 150 }),
      thresholds: { swimCssSecPer100m: 100, ...hrTh },
    })
    expect(r.variants.pace?.intensity).toBeCloseTo(1, 5)
    expect(r.loadType).toBe('hr')
  })
})

describe('HR load (HRSS)', () => {
  it('Banister TRIMP for one hour at LTHR', () => {
    // HRr = 121/141 = 0.858; 60 × 0.858 × 0.64 × e^(1.92 × 0.858) ≈ 171.2
    expect(trimpPerHourAtLthr(hrTh)!).toBeCloseTo(171.2, 0)
    const r = computeLoad({ sport: 'run', movingSec: 3600, streams: steady(3600, { hr: 172 }), thresholds: hrTh })
    expect(r.variants.hr!.load).toBeCloseTo(100, 0)
  })
  it('uses the female curve when the athlete is female', () => {
    expect(trimpPerHourAtLthr({ ...hrTh, sex: 'female' })!).not.toBeCloseTo(trimpPerHourAtLthr(hrTh)!, 0)
  })
  it('ignores stopped samples and paused-timer gaps', () => {
    const s = steady(3600, { hr: 172 })
    const base = trimp(s, hrTh)!
    const halfMoving = trimp({ ...s, moving: s.time.map((t) => t < 1800) }, hrTh)!
    expect(halfMoving / base).toBeCloseTo(0.5, 2)
    // Every 30 s sample (timer paused in between) contributes nothing.
    expect(trimp(steady(3600, { hr: 172 }, 30), hrTh)).toBeNull()
  })
  it('needs resting and max HR', () => {
    expect(trimp(steady(60, { hr: 150 }), { sex: 'male' })).toBeNull()
  })
})

describe('load selection', () => {
  it('estimates sessions with no HR, power or pace', () => {
    const r = computeLoad({ sport: 'other', movingSec: 3600, thresholds: {} })
    expect(r.loadType).toBe('estimate')
    expect(r.load).toBe(36)
  })
  it('honours an explicit preference', () => {
    const r = computeLoad({
      sport: 'swim',
      movingSec: 2000,
      distanceM: 2000,
      streams: steady(2000, { hr: 150 }),
      thresholds: { swimCssSecPer100m: 100, ...hrTh },
      preference: ['pace', 'hr'],
    })
    expect(r.loadType).toBe('pace')
  })
})

describe('garmin normalize', () => {
  it('maps activity types like the intervals normalizer', () => {
    expect(garminSport('trail_running')).toBe('run')
    expect(garminSport('indoor_cycling')).toBe('bike')
    expect(garminSport('lap_swimming')).toBe('swim')
    expect(garminSport('open_water_swimming')).toBe('swim')
    expect(garminSport('strength_training')).toBe('strength')
    expect(garminSport('bouldering')).toBe('climbing')
    expect(garminSport('hiking')).toBe('other')
    expect(garminSport('walking')).toBe('other')
    expect(loadSport('virtual_ride')).toBe('bike')
  })
  it('normalizes a day from the real response shapes', () => {
    const day = normalizeGarminDay('2026-10-19', {
      summary: {
        heartRate: { minValue: 45, maxValue: 144, restingValue: 51 },
        bodyBattery: { minValue: 22, maxValue: 64, chargedValue: 54, drainedValue: 48, latestValue: 28 },
        stress: { avgLevel: 31, maxLevel: 96, qualifier: 'BALANCED', highStressProportion: 0.052, restProportion: 0.41 },
        respiration: { avgValue: 14, minValue: 9, maxValue: 22 },
        intensityMinutes: { moderate: 20, vigorous: 61 },
        movement: { steps: { value: 14624 } },
      },
      sleep: {
        sleepTimeSeconds: 23700,
        deepSleepSeconds: 3600,
        lightSleepSeconds: 17500,
        remSleepSeconds: 2600,
        awakeSleepSeconds: 300,
        sleepScores: { overall: { value: 76, qualifierKey: 'FAIR' } },
        sleepNeed: { baseline: 480, actual: 500, feedback: 'INCREASED' },
      },
      hrv: { lastNightAvg: 102, weeklyAvg: 85, lastNight5MinHigh: 136, status: 'BALANCED', baseline: { balancedLow: 69, balancedUpper: 117 } },
      weight: { weight: 75000 },
    })
    expect(day.restingHr).toBe(51)
    expect(day.sleep?.score).toBe(76)
    expect(day.sleep?.needMin).toBe(500)
    expect(day.hrv).toMatchObject({ lastNightAvg: 102, baselineLow: 69, baselineHigh: 117, status: 'BALANCED' })
    expect(day.bodyBattery).toMatchObject({ charged: 54, drained: 48, end: 28 })
    expect(day.stress?.highPct).toBe(5.2)
    expect(day.steps).toBe(14624)
    expect(day.weightKg).toBe(75)
  })
  it('leaves sections null when Garmin has no data', () => {
    const day = normalizeGarminDay('2026-01-01', {})
    expect(day.sleep).toBeNull()
    expect(day.hrv).toBeNull()
    expect(day.bodyBattery).toBeNull()
  })
})

describe('unzip', () => {
  it('reads a deflated single-file archive', () => {
    const payload = Buffer.from('FIT file bytes '.repeat(50))
    const zip = makeZip('123_ACTIVITY.fit', payload)
    expect(isZip(zip)).toBe(true)
    const [entry] = unzipEntries(zip)
    expect(entry!.name).toBe('123_ACTIVITY.fit')
    expect(entry!.data.equals(payload)).toBe(true)
  })
})

/** Build a one-entry deflate ZIP (local header + central directory + EOCD). */
function makeZip(name: string, data: Buffer): Buffer {
  const comp = zlib.deflateRawSync(data)
  const nameBuf = Buffer.from(name)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(8, 8)
  local.writeUInt32LE(comp.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(comp.length, 20)
  central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(nameBuf.length, 28)
  central.writeUInt32LE(0, 42)
  const cdOffset = local.length + nameBuf.length + comp.length
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(1, 8)
  eocd.writeUInt16LE(1, 10)
  eocd.writeUInt32LE(central.length + nameBuf.length, 12)
  eocd.writeUInt32LE(cdOffset, 16)
  return Buffer.concat([local, nameBuf, comp, central, nameBuf, eocd])
}

describe('device duplicates', () => {
  const base = { sport: 'bike', movingSec: 7000, hasFile: true, isLeg: false }
  it('keeps the powered Edge ride over the watch bike leg', async () => {
    const { findDuplicates } = await import('../../server/services/garmin/dedupe')
    const t = Date.parse('2026-08-30T08:00:00Z')
    const dup = findDuplicates([
      { ...base, gid: 'watch-leg', startMs: t + 30_000, endMs: t + 9_000_000, hasPower: false, isLeg: true },
      { ...base, gid: 'edge', startMs: t, endMs: t + 9_100_000, hasPower: true },
    ])
    expect(dup.get('watch-leg')).toBe('edge')
    expect(dup.has('edge')).toBe(false)
  })
  it('leaves back-to-back and cross-sport sessions alone', async () => {
    const { findDuplicates } = await import('../../server/services/garmin/dedupe')
    const t = Date.parse('2026-10-01T06:00:00Z')
    const dup = findDuplicates([
      { ...base, gid: 'ride', startMs: t, endMs: t + 3_600_000, hasPower: true },
      { ...base, gid: 'run', sport: 'run', startMs: t + 600_000, endMs: t + 3_000_000, hasPower: false },
      { ...base, gid: 'ride2', startMs: t + 3_500_000, endMs: t + 7_200_000, hasPower: true },
    ])
    expect(dup.size).toBe(0)
  })
})
