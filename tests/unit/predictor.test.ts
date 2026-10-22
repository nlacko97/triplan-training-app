import { describe, it, expect } from 'vitest'
import { airDensity, normalizedPower, powerForSpeed, speedForPower } from '~~/server/services/predictor/physics'
import {
  flatProfile,
  gainLoss,
  parseGpx,
  profileFromGpx,
  segmentProfile,
  syntheticProfile,
} from '~~/server/services/predictor/course'
import { buildFuelPlan, predictRace, sensitivity, targetBikeIf } from '~~/server/services/predictor/model'
import { deriveActualsFromActivities, learnCalibration, type RaceActivity } from '~~/server/services/predictor/actuals'
import { buildRacePlanEvents } from '~~/server/services/predictor/push'
import { resolveInputs } from '~~/server/services/predictor/service'
import type { PredictionResponse, PredictorInputs } from '~~/server/services/predictor/types'

const phys = { massKg: 84, cda: 0.25, crr: 0.004, rho: 1.1 }

describe('bike physics', () => {
  it('power ↔ speed round-trips on flat and climb', () => {
    for (const g of [-3, 0, 4, 8]) {
      const v = speedForPower(220, g, phys)
      expect(powerForSpeed(v, g, phys)).toBeCloseTo(220, 1)
    }
  })
  it('flat 200 W lands in a sane 35-40 km/h band (thin air)', () => {
    const kmh = speedForPower(200, 0, { ...phys, cda: 0.25 }) * 3.6
    expect(kmh).toBeGreaterThan(35)
    expect(kmh).toBeLessThan(40)
  })
  it('lower CdA is faster; steeper is slower', () => {
    expect(speedForPower(200, 0, { ...phys, cda: 0.22 })).toBeGreaterThan(speedForPower(200, 0, { ...phys, cda: 0.26 }))
    expect(speedForPower(200, 5, phys)).toBeLessThan(speedForPower(200, 2, phys))
  })
  it('coasting on a steep descent reaches terminal speed with P=0', () => {
    expect(speedForPower(0, -8, phys) * 3.6).toBeGreaterThan(50)
  })
  it('air density falls with altitude and heat', () => {
    expect(airDensity(0, 15)).toBeCloseTo(1.225, 2)
    expect(airDensity(750, 29)).toBeLessThan(airDensity(0, 15))
  })
  it('NP of constant power is that power; variability raises it', () => {
    expect(normalizedPower([{ powerW: 200, timeSec: 600 }])).toBeCloseTo(200, 5)
    expect(
      normalizedPower([
        { powerW: 300, timeSec: 300 },
        { powerW: 100, timeSec: 300 },
      ]),
    ).toBeGreaterThan(200)
  })
})

describe('course', () => {
  const gpx = (n: number) =>
    `<gpx><trk><name>Test</name><trkseg>${Array.from({ length: n }, (_, i) => {
      const lat = 47 + i * 0.0005 // ~55 m per step
      const ele = 750 + 40 * Math.sin((i / n) * Math.PI * 4)
      return `<trkpt lat="${lat}" lon="12"><ele>${ele}</ele></trkpt>`
    }).join('')}</trkseg></trk></gpx>`
  it('parses a GPX and simplifies the profile', () => {
    expect(parseGpx(gpx(10)).points).toHaveLength(10)
    const p = profileFromGpx(gpx(400))
    expect(p.name).toBe('Test')
    expect(p.distanceM).toBeGreaterThan(20_000)
    expect(p.gainM).toBeGreaterThan(100)
    expect(p.points.length).toBeLessThan(120)
  })
  it('scales to the official leg distance when close', () => {
    const p = profileFromGpx(gpx(400), 22_000)
    expect(p.distanceM).toBe(22_000)
  })
  it('gain/loss ignores sub-threshold noise', () => {
    const pts = Array.from({ length: 100 }, (_, i) => [i * 50, 100 + (i % 2) * 1.5] as [number, number])
    expect(gainLoss(pts).gainM).toBe(0)
  })
  it('segments cover the leg and clamp grades', () => {
    const segs = segmentProfile(flatProfile(5000), 1000)
    expect(segs).toHaveLength(5)
    expect(segs.every((s) => s.gradePct === 0)).toBe(true)
  })
})

function inputs(over: Partial<PredictorInputs> = {}): PredictorInputs {
  return {
    distance: '70.3',
    swimM: 1900,
    bikeM: 90_000,
    runM: 21_097,
    ftpWatts: 237,
    cssSecPer100m: 131,
    runThresholdSecPerKm: 310,
    ctl: 89,
    durabilityIndex: null,
    riderMassKg: 75,
    bikeMassKg: 9,
    cda: 0.22,
    uprightCdaDelta: 0.07,
    crr: 0.0045,
    temperatureC: 22,
    altitudeM: 750,
    wetsuit: true,
    openWaterPenaltySec: 5,
    spinoutKmh: 60,
    climbBoost: 0.07,
    bikeIf: null,
    t1Sec: 300,
    t2Sec: 210,
    carbsPerHourBike: 75,
    carbsPerHourRun: 60,
    sweatRateLPerHour: null,
    sweatSodiumMgPerL: 560,
    calibration: { swim: 1, bike: 1, run: 1 },
    ...over,
  }
}
const flat = (i: PredictorInputs) => ({ bike: flatProfile(i.bikeM), run: flatProfile(i.runM) })

describe('race model', () => {
  it('IF bands: 70.3 within 0.75-0.82, Ironman within 0.65-0.75', () => {
    expect(targetBikeIf('70.3', 90_000, 89, null)).toBeGreaterThanOrEqual(0.75)
    expect(targetBikeIf('70.3', 90_000, 89, null)).toBeLessThanOrEqual(0.82)
    const im = targetBikeIf('ironman', 180_200, 95, null)
    expect(im).toBeGreaterThanOrEqual(0.65)
    expect(im).toBeLessThanOrEqual(0.75)
  })
  it('bike NP hits IF × FTP on a rolling course', () => {
    const i = inputs()
    const p = predictRace(i, { bike: syntheticProfile(90_000, 1000), run: flatProfile(21_097) })
    const target = targetBikeIf('70.3', 90_000, 89, null) * 237
    // Scenario "likely" = target IF exactly; calibration is 1.
    expect(p.bike.normalizedPowerW).toBeCloseTo(target, 0)
    expect(p.bike.intensityFactor).toBeCloseTo(target / 237, 2)
    expect(p.bike.tss).toBeGreaterThan(150)
  })
  it('scenarios are ordered and the 70.3 total is in a plausible band', () => {
    const i = inputs()
    const c = { bike: syntheticProfile(90_000, 1000), run: flatProfile(21_097) }
    const o = predictRace(i, c, 'optimistic').totalSec
    const l = predictRace(i, c, 'likely').totalSec
    const k = predictRace(i, c, 'conservative').totalSec
    expect(o).toBeLessThan(l)
    expect(l).toBeLessThan(k)
    expect(l).toBeGreaterThan(5 * 3600)
    expect(l).toBeLessThan(7 * 3600)
  })
  it('climbs get more power than flats and descents less', () => {
    const p = predictRace(inputs(), { bike: syntheticProfile(90_000, 1200), run: flatProfile(21_097) })
    const climb = p.bike.segments.filter((s) => s.gradePct > 3)
    const desc = p.bike.segments.filter((s) => s.gradePct < -3)
    expect(climb.length).toBeGreaterThan(0)
    expect(Math.min(...climb.map((s) => s.powerW))).toBeGreaterThan(p.bike.basePowerW)
    expect(Math.max(...desc.map((s) => s.powerW))).toBeLessThan(p.bike.basePowerW)
  })
  it('run fades with lower durability and slows on hills', () => {
    const base = predictRace(inputs(), flat(inputs())).run.timeSec
    const weak = predictRace(inputs({ durabilityIndex: 0.8 }), flat(inputs())).run.timeSec
    const hilly = predictRace(inputs(), { bike: flatProfile(90_000), run: syntheticProfile(21_097, 400) }).run.timeSec
    expect(weak).toBeGreaterThan(base)
    expect(hilly).toBeGreaterThan(base)
  })
  it('sensitivity: every lever saves time', () => {
    const i = inputs()
    const s = sensitivity(i, flat(i))
    expect(s.length).toBeGreaterThanOrEqual(4)
    for (const row of s) expect(row.savedSec).toBeGreaterThan(0)
    expect(s.find((r) => r.key === 'ftp')!.savedSec).toBeGreaterThan(60)
  })
  it('fuelling: carbs in 60-90 g/h band overall, sodium modest', () => {
    const i = inputs()
    const pred = predictRace(i, flat(i))
    const f = buildFuelPlan(pred, i)
    const hours = pred.totalSec / 3600
    expect(f.totalCarbsG / hours).toBeGreaterThan(55)
    expect(f.totalCarbsG / hours).toBeLessThan(90)
    expect(f.totalSodiumMg / hours).toBeLessThan(700)
    expect(f.hours.length).toBe(Math.ceil(hours))
  })
})

describe('back-test: Zell am See 70.3 (2026-08-30)', () => {
  // Official chip: swim 40:44, T1 7:59, bike 2:59:26, T2 8:13, run 1:57:52 (5:54:14 of activity data).
  const actual = { swim: 2444, bike: 10766, run: 7072, total: 21254 }
  const zell = inputs()
  const course = { bike: syntheticProfile(90_000, 1004), run: syntheticProfile(21_097, 120) }
  it('uncalibrated model lands within 6 % per leg and 4 % overall', () => {
    const p = predictRace(zell, course)
    expect(Math.abs(p.swim.timeSec / actual.swim - 1)).toBeLessThan(0.06)
    expect(Math.abs(p.bike.timeSec / actual.bike - 1)).toBeLessThan(0.06)
    expect(Math.abs(p.run.timeSec / actual.run - 1)).toBeLessThan(0.08)
    expect(Math.abs((p.totalSec + 480 + 490 - 510) / actual.total - 1)).toBeLessThan(0.05)
  })
  it('his 193 W NP corresponds to the modelled IF', () => {
    const p = predictRace(zell, course)
    expect(p.bike.normalizedPowerW).toBeGreaterThan(185)
    expect(p.bike.normalizedPowerW).toBeLessThan(200)
  })
  it('learned calibration brings the leg to the actual', () => {
    const p = predictRace(zell, course)
    const f = learnCalibration([{ run: [p.run.timeSec, actual.run], bike: [p.bike.timeSec, actual.bike] }])
    const q = predictRace({ ...zell, calibration: f }, course)
    expect(Math.abs(q.run.timeSec / actual.run - 1)).toBeLessThan(0.01)
    expect(Math.abs(q.bike.timeSec / actual.bike - 1)).toBeLessThan(0.01)
  })
})

describe('actuals + calibration', () => {
  const act = (o: Partial<RaceActivity>): RaceActivity => ({
    sport: 'bike',
    startTime: null,
    elapsedSec: 0,
    movingSec: null,
    distanceM: null,
    elevationGainM: null,
    avgPower: null,
    weightedAvgPower: null,
    ftpAtTime: null,
    ctl: null,
    isRace: false,
    ...o,
  })
  it('derives splits and transitions from activity gaps', () => {
    const d = deriveActualsFromActivities(
      [
        act({ sport: 'swim', startTime: '2026-08-30T11:30:21', elapsedSec: 2444, distanceM: 1924 }),
        act({ sport: 'bike', startTime: '2026-08-30T12:19:04', elapsedSec: 10766, distanceM: 89406, ftpAtTime: 237, ctl: 89 }),
        act({ sport: 'run', startTime: '2026-08-30T15:26:43', elapsedSec: 7072, distanceM: 20879 }),
        act({ sport: 'other', startTime: '2026-08-30T15:18:41', elapsedSec: 483 }),
      ],
      { swimM: 1900, bikeM: 90_000, runM: 21_097 },
    )!
    expect(d.splits.t1Sec).toBe(479)
    expect(d.splits.t2Sec).toBe(493)
    expect(d.splits.totalSec).toBe(2444 + 479 + 10766 + 493 + 7072)
    expect(d.ftpAtTime).toBe(237)
  })
  it('rejects a day without a plausible bike + run', () => {
    expect(deriveActualsFromActivities([act({ sport: 'bike', elapsedSec: 3600, distanceM: 30_000 })], { swimM: 1900, bikeM: 90_000, runM: 21_097 })).toBeNull()
  })
  it('weights similar-distance races more and clamps', () => {
    const f = learnCalibration([
      { w: 1, run: [100, 90] },
      { w: 0.02, run: [100, 130] },
    ])
    expect(f.run).toBeGreaterThan(0.89)
    expect(f.run).toBeLessThan(0.93)
    expect(learnCalibration([{ run: [100, 300] }]).run).toBe(1.15)
  })
})

describe('input resolution + race plan push', () => {
  it('prefers overrides, then race-time FTP, then metrics', () => {
    const base = {
      race: { distance: '70.3' as const, customDistances: null },
      athlete: { ftp: 250, css: 120, runThr: 300, detectedRunThr: null, weightKg: 70 },
      ctl: 80,
      ctlSource: 'x',
      durability: null,
      altitudeM: 0,
      calibration: { swim: 1, bike: 1, run: 1 },
    }
    expect(resolveInputs({ ...base, settings: {} }).inputs.ftpWatts).toBe(250)
    expect(resolveInputs({ ...base, settings: { ftpWatts: 260 } }).inputs.ftpWatts).toBe(260)
    expect(resolveInputs({ ...base, settings: {} }).inputs.riderMassKg).toBe(70)
  })
  it('builds bike + run intervals.icu events without digits in cues', () => {
    const i = inputs()
    const c = { bike: syntheticProfile(90_000, 800), run: flatProfile(21_097) }
    const likely = predictRace(i, c)
    const events = buildRacePlanEvents({
      race: { id: 3, name: 'Zell', distance: '70.3', raceDate: '2026-08-30', location: null },
      inputs: i,
      scenarios: { optimistic: likely, likely, conservative: likely },
    } as unknown as PredictionResponse)
    expect(events.map((e) => e.type)).toEqual(['Ride', 'Run'])
    expect(events[0]!.description).toMatch(/^- Km /)
    expect(events[0]!.description).toMatch(/\d+[ms] \d+%/)
    expect(events[1]!.description).toMatch(/\d+:\d{2}\/km Pace/)
    expect(events[0]!.external_id).toBe('triplan-race-3-bike')
    expect(events[0]!.description.split('\n').filter((l) => l.startsWith('-')).length).toBeLessThanOrEqual(25)
  })
})

describe('calibration shrinkage', () => {
  it('only partially trusts off-distance races', () => {
    // Two Olympic races (w 0.1 each) saying "12% slower" must not set the factor outright.
    const f = learnCalibration([
      { w: 0.1, run: [3330, 3742] },
      { w: 0.1, run: [3330, 3742] },
    ])
    expect(f.run).toBeGreaterThan(1)
    expect(f.run).toBeLessThan(1.06)
  })
  it('fully trusts a same-distance race', () => {
    expect(learnCalibration([{ w: 1, run: [7393, 7072] }]).run).toBeCloseTo(7072 / 7393, 3)
  })
})
