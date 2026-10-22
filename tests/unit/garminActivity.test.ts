import { describe, it, expect } from 'vitest'
import { garminDayToWellness, garminExternalId, normalizeGarminActivity } from '../../server/services/garmin/normalize'
import type { GarminDay } from '../../shared/types/garmin'
import type { FitSummary } from '../../server/services/sync/fitSummary'

/**
 * Garmin activity-list summaries (trimmed real Personal API responses, Oct
 * 2026) → the normalized Activity every page reads. Expected values are what
 * intervals.icu produced for the same activities where the two can agree.
 */

const run = {
  activityId: 24781477096,
  activityName: 'Cluj-Napoca Running',
  activityType: { typeId: 1, typeKey: 'running', parentTypeId: 17 },
  eventType: { typeId: 9, typeKey: 'uncategorized' },
  startTimeLocal: '2026-10-19 19:09:09',
  startTimeGMT: '2026-10-19 16:09:09',
  distance: 9290.5400390625,
  duration: 3602.444091796875,
  movingDuration: 3600.1589965820312,
  elapsedDuration: 3707.944091796875,
  elevationGain: 32.94999998807907,
  elevationLoss: 29.349999994039536,
  averageSpeed: 2.5789999961853027,
  avgGradeAdjustedSpeed: 2.5759999752044673,
  averageHR: 127,
  maxHR: 138,
  avgPower: 307,
  normPower: 308,
  calories: 655,
  averageRunningCadenceInStepsPerMinute: 162.734375,
  avgGroundContactTime: 260.20001220703125,
  avgGroundContactBalance: 50.52000045776367,
  avgVerticalOscillation: 10.55,
  avgVerticalRatio: 10.9399995803833,
  avgStrideLength: 95,
  avgRespirationRate: 32.959999084472656,
  aerobicTrainingEffect: 2.5999999046325684,
  anaerobicTrainingEffect: 0,
  waterEstimated: 952,
  activityTrainingLoad: 56.02764892578125,
  hrTimeInZone_1: 53.336,
  hrTimeInZone_2: 3451.009,
  hrTimeInZone_3: 78.984,
  hrTimeInZone_4: 0,
  hrTimeInZone_5: 0,
  powerTimeInZone_1: 1874.855,
  powerTimeInZone_2: 1553.992,
  isParent: false,
}
const runComputed = {
  version: 4,
  load: 54,
  loadType: 'pace',
  intensity: 0.737,
  sport: 'run',
  streams: true,
  variants: {
    hr: { load: 34.62410282106509, trimp: 59.27, trimpPerHourAtLthr: 171.19 },
    pace: { load: 54.280389551144914, speedMs: 2.576, intensity: 0.7367, thresholdSpeedMs: 3.4965 },
    estimate: { load: 36.0 },
  },
  thresholds: { sex: 'male', lthr: 172, maxHr: 192, ftpWatts: 237, restingHr: 51, swimCssSecPer100m: 120, runThresholdSecPerKm: 286 },
}

const ride = {
  activityId: 24804799790,
  activityName: 'Cluj-Napoca Road Cycling',
  activityType: { typeId: 10, typeKey: 'road_biking', parentTypeId: 2 },
  eventType: { typeId: 9, typeKey: 'uncategorized' },
  startTimeLocal: '2026-10-21 17:11:46',
  startTimeGMT: '2026-10-21 14:11:46',
  distance: 49802,
  duration: 7577.966796875,
  movingDuration: 7552.846008300781,
  elapsedDuration: 7945.966796875,
  elevationGain: 543,
  elevationLoss: 539,
  averageSpeed: 6.572000026702881,
  averageHR: 114,
  avgPower: 137,
  normPower: 168,
  averageBikingCadenceInRevPerMinute: 75,
  powerTimeInZone_1: 3000,
  powerTimeInZone_2: 2500,
  powerTimeInZone_3: 1000,
  powerTimeInZone_4: 500,
  powerTimeInZone_5: 300,
  powerTimeInZone_6: 100,
  powerTimeInZone_7: 50,
  isParent: false,
}
const rideComputed = {
  version: 4,
  load: 103,
  loadType: 'power',
  intensity: 0.702,
  sport: 'bike',
  streams: true,
  variants: {
    hr: { load: 54.436519363307156, trimp: 98.9, trimpPerHourAtLthr: 181.7 },
    power: { npW: 166.37529597875948, load: 103.39251975142191, intensity: 0.702 },
  },
  thresholds: { ftpWatts: 237, lthr: 172 },
}

const poolSwim = {
  activityId: 24786266889,
  activityName: 'Pool Swim',
  activityType: { typeId: 27, typeKey: 'lap_swimming', parentTypeId: 26 },
  eventType: { typeId: 9, typeKey: 'uncategorized' },
  startTimeLocal: '2026-10-20 06:19:06',
  startTimeGMT: '2026-10-20 03:19:06',
  distance: 3800,
  duration: 5258.67919921875,
  movingDuration: 4457.93798828125,
  elapsedDuration: 5608.15576171875,
  averageSpeed: 0.878000020980835,
  averageHR: 132,
  avgStrokes: 25.299999237060547,
  averageSwolf: 82,
  poolLength: 5000,
  unitOfPoolLength: { unitKey: 'meter' },
  averageSwimCadenceInStrokesPerMinute: 27,
  isParent: false,
}

const raceParent = {
  activityId: 24174708031,
  activityName: 'Zell am See Multisport',
  activityType: { typeKey: 'multi_sport' },
  eventType: { typeId: 1, typeKey: 'race' },
  startTimeLocal: '2026-08-30 11:30:21',
  isParent: true,
}
const owsLeg = {
  activityId: 24174707181,
  parentId: 24174708031,
  activityName: 'Open Water Swimming',
  activityType: { typeId: 28, typeKey: 'open_water_swimming', parentTypeId: 26 },
  eventType: { typeId: 9, typeKey: 'uncategorized' },
  startTimeLocal: '2026-08-30 11:30:21',
  startTimeGMT: '2026-08-30 09:30:21',
  distance: 1924.25,
  duration: 2443.4599609375,
  movingDuration: 2425,
  elapsedDuration: 2443.4599609375,
  averageSpeed: 0.7879999876022339,
  averageHR: 144,
  averageSwolf: 48,
  isParent: false,
}

describe('normalizeGarminActivity', () => {
  it('maps a run like intervals does (pace, GAP, dynamics, engine load)', () => {
    const a = normalizeGarminActivity(run, runComputed, null, { syncedAtIso: '2026-10-22T00:00:00.000Z' })
    expect(a.externalId).toBe('g24781477096')
    expect(a.source).toBe('garmin')
    expect(a.sport).toBe('run')
    expect(a.date).toBe('2026-10-19')
    expect(a.startTime).toBe('2026-10-19T19:09:09')
    expect(a.movingTimeSec).toBe(3600)
    expect(a.elapsedTimeSec).toBe(3708)
    expect(a.paceSecondsPerKm).toBeCloseTo(387.75, 1)
    expect(a.gradeAdjustedPaceSecondsPerKm).toBeCloseTo(388.2, 1)
    expect(a.trainingLoad).toBe(54) // intervals: 55
    expect(a.intensity).toBe(0.737) // intervals: 0.741
    expect(a.hrLoad).toBe(35) // intervals: 35
    expect(a.lthr).toBe(172)
    // Dynamics in the same units intervals' row has (mm, %, m).
    expect(a.groundContactMs).toBe(260)
    expect(a.groundContactBalancePct).toBe(50.5)
    expect(a.verticalOscillationMm).toBe(105.5)
    expect(a.verticalRatioPct).toBe(10.94)
    expect(a.stepLengthM).toBe(0.95)
    // Run power is the watch's, never the bike-style avg/NP fields.
    expect(a.runPowerW).toBe(307)
    expect(a.avgPower).toBeNull()
    expect(a.weightedAvgPower).toBeNull()
    expect(a.avgCadence).toBeCloseTo(162.7, 1)
    expect(a.trainingEffectAerobic).toBe(2.6)
    expect(a.estSweatLossMl).toBe(952)
    expect(a.hrZoneTimesSec).toEqual([53, 3451, 79, 0, 0])
    expect(a.powerZoneTimesSec).toBeNull()
    expect(a.elevationGainM).toBe(33)
    expect(a.elevationSource).toBe('device')
    expect(a.isRace).toBe(false)
    expect(a.isTrainer).toBe(false)
    // Fitness is a daily series, never stamped per activity.
    expect(a.ctl).toBeNull()
  })

  it('maps a ride with the engine NP, power load and power zones', () => {
    const a = normalizeGarminActivity(ride, rideComputed)
    expect(a.sport).toBe('bike')
    expect(a.avgPower).toBe(137)
    expect(a.weightedAvgPower).toBe(166) // intervals: 164; device normPower 168
    expect(a.powerLoad).toBe(103)
    expect(a.trainingLoad).toBe(103) // intervals: 101
    expect(a.ftpAtTime).toBe(237)
    expect(a.efficiencyFactor).toBeCloseTo(166.375 / 114, 2)
    expect(a.avgCadence).toBe(75)
    expect(a.powerZoneTimesSec?.map((z) => z.id)).toEqual(['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6', 'Z7'])
    expect(a.gradeAdjustedPaceSecondsPerKm).toBeNull()
  })

  it('flags indoor rides as trainer', () => {
    const a = normalizeGarminActivity({ ...ride, activityType: { typeKey: 'indoor_cycling' } }, rideComputed)
    expect(a.isTrainer).toBe(true)
  })

  it('maps a pool swim from the summary when there is no FIT file', () => {
    const a = normalizeGarminActivity(poolSwim, { version: 4, load: 51, loadType: 'hr', intensity: null, variants: { hr: { load: 50.5, trimp: 91, trimpPerHourAtLthr: 180 } } })
    expect(a.sport).toBe('swim')
    expect(a.trainingLoad).toBe(51) // intervals: 50
    expect(a.intensity).toBeNull()
    expect(a.movingTimeSec).toBe(4458) // intervals: 4459
    expect(a.paceSecondsPerKm).toBeCloseTo(1138.95, 1)
    expect(a.swimPoolLengthM).toBe(50)
    expect(a.swolf).toBe(82)
    expect(a.swimStrokesPerLength).toBe(25.3)
    expect(a.avgCadence).toBe(27)
  })

  it('prefers FIT per-length swim figures (freestyle with strokes only)', () => {
    const lengths = [
      ...Array.from({ length: 6 }, () => ({ sec: 50, strokes: 24, stroke: 'freestyle' })),
      { sec: 70, strokes: 0, stroke: 'drill' },
    ]
    const fit: FitSummary = {
      status: 'ok', version: 2, totalAscentM: null, totalDescentM: null, timerTimeSec: null, elapsedTimeSec: null,
      trainingEffectAerobic: null, trainingEffectAnaerobic: null, primaryBenefit: 3, trainingLoadPeak: null,
      estSweatLossMl: null, avgRespirationBpm: null, maxRespirationBpm: null, minRespirationBpm: null,
      avgTempC: 27, maxTempC: null, runForm: null, laps: null, swim: { poolLengthM: 50, lengths },
    }
    const a = normalizeGarminActivity(poolSwim, null, fit)
    expect(a.swimStrokesPerLength).toBe(24)
    expect(a.swimSecPerLength).toBe(50)
    expect(a.swolf).toBe(74)
    expect(a.primaryBenefit).toBe(3)
    expect(a.avgTempC).toBe(27)
    expect(a.trainingLoad).toBeNull()
  })

  it('multisport legs inherit the race flag from the parent', () => {
    const leg = normalizeGarminActivity(owsLeg, { version: 4, load: 39, loadType: 'hr', intensity: null, variants: {} }, null, { parent: raceParent })
    expect(leg.sport).toBe('swim')
    expect(leg.isRace).toBe(true)
    expect(leg.externalId).toBe(garminExternalId(24174707181))
    expect(normalizeGarminActivity(owsLeg, null).isRace).toBe(false)
  })

  it('reads Garmin RPE (10–100) onto the 1–10 scale', () => {
    const a = normalizeGarminActivity({ ...run, directWorkoutRpe: 70 }, runComputed)
    expect(a.perceivedExertion).toBe(7)
    expect(a.sessionRpe).toBe(420)
  })
})

describe('garminDayToWellness', () => {
  const day: GarminDay = {
    date: '2026-10-20',
    restingHr: 48,
    minHr: 46,
    maxHr: 154,
    sleep: {
      durationSec: 20880, deepSec: 3480, lightSec: 14340, remSec: 3060, awakeSec: 0, score: 73, scoreQualifier: 'FAIR',
      awakeCount: 0, avgSleepStress: 14, avgRespiration: 12, avgHr: 52, needMin: 510, needBaselineMin: 480, needFeedback: 'INCREASED',
    },
    hrv: { lastNightAvg: 96, lastNight5MinHigh: 136, weeklyAvg: 79, status: 'BALANCED', baselineLow: 69, baselineHigh: 117 },
    bodyBattery: { min: 25, max: 81, charged: 64, drained: 62, end: 30 },
    stress: { avg: 26, max: 99, qualifier: 'balanced', highPct: 2, restPct: 47 },
    respiration: { avg: 13, min: 6, max: 26 },
    intensityMinutes: { moderate: 34, vigorous: 75 },
    steps: 8374,
    weightKg: null,
  }

  it('fills the fields wellness readers use', () => {
    const w = garminDayToWellness(day, '2026-10-22T00:00:00.000Z')
    expect(w).toMatchObject({
      date: '2026-10-20',
      hrvRmssd: 96,
      restingHr: 48,
      sleepDurationSec: 20880,
      sleepScore: 73,
      stress: 26,
      bodyBattery: 81,
      respiration: 13,
      steps: 8374,
      readiness: null,
      ctl: null,
      atl: null,
    })
  })

  it('leaves nights without a watch empty', () => {
    const w = garminDayToWellness({ ...day, sleep: null, hrv: null, restingHr: null }, 'x')
    expect(w.hrvRmssd).toBeNull()
    expect(w.sleepDurationSec).toBeNull()
    expect(w.sleepScore).toBeNull()
    expect(w.restingHr).toBeNull()
  })
})
