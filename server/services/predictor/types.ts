/**
 * Race predictor — shared types. Pure data shapes only (no runtime imports) so
 * the app can `import type` them for the race detail page.
 */

export type RaceDistanceKey = 'sprint' | 'olympic' | '70.3' | 'ironman' | 'custom'
export type CourseLeg = 'swim' | 'bike' | 'run'
export type CourseSource = 'gpx' | 'activity' | 'default' | 'synthetic'

/** [distance from start (m), elevation (m)] — simplified course polyline. */
export type ProfilePoint = [number, number]

export type CourseProfile = {
  source: CourseSource
  name: string | null
  distanceM: number
  gainM: number
  lossM: number
  minEleM: number
  maxEleM: number
  /** Douglas–Peucker simplified (distance, elevation) polyline. */
  points: ProfilePoint[]
}

/** One physics/pace segment along a leg. */
export type CourseSegment = {
  startM: number
  endM: number
  lengthM: number
  /** Percent, e.g. 4.5 = 4.5 % climb. */
  gradePct: number
  eleStartM: number
  eleEndM: number
}

/** Per-race predictor knobs. Every field optional; defaults fill the rest. */
export type PredictorSettings = {
  /** Air temperature on race day, °C (drives air density + fluids). */
  temperatureC?: number | null
  /** Course altitude for air density, m. Defaults to the bike course mean. */
  altitudeM?: number | null
  wetsuit?: boolean | null
  /** Open-water penalty vs pool CSS, s/100m (sighting, chop, no walls). */
  openWaterPenaltySec?: number | null
  /** In-aero CdA, m². Upright CdA = cda + uprightCdaDelta. */
  cda?: number | null
  uprightCdaDelta?: number | null
  crr?: number | null
  bikeMassKg?: number | null
  riderMassKg?: number | null
  /** Speed above which the rider spins out and stops pedalling, km/h. */
  spinoutKmh?: number | null
  /** Pin a bike NP intensity factor instead of the distance/CTL model. */
  bikeIf?: number | null
  /** Climb power boost, fraction (0.05–0.10). */
  climbBoost?: number | null
  /** Threshold overrides — otherwise read from athlete metrics. */
  ftpWatts?: number | null
  cssSecPer100m?: number | null
  runThresholdSecPerKm?: number | null
  /** Race-day CTL override (otherwise current/race-day CTL). */
  ctl?: number | null
  /** Durability 0–1 (1 = no late fade). From the durability module if present. */
  durabilityIndex?: number | null
  t1Sec?: number | null
  t2Sec?: number | null
  /** Fuelling. */
  carbsPerHourBike?: number | null
  carbsPerHourRun?: number | null
  gutTrained?: boolean | null
  sweatRateLPerHour?: number | null
  sweatSodiumMgPerL?: number | null
  /** Apply the per-athlete calibration learned from past races. */
  applyCalibration?: boolean | null
  /** Official chip splits for back-testing a past race (seconds). */
  actualSplits?: ActualSplits | null
}

export type ActualSplits = {
  swimSec?: number | null
  t1Sec?: number | null
  bikeSec?: number | null
  t2Sec?: number | null
  runSec?: number | null
  totalSec?: number | null
  source?: 'official' | 'activities' | 'race_results'
}

/** Fully-resolved athlete + condition inputs fed to the model. */
export type PredictorInputs = {
  distance: RaceDistanceKey
  swimM: number
  bikeM: number
  runM: number
  ftpWatts: number
  cssSecPer100m: number
  runThresholdSecPerKm: number
  ctl: number
  durabilityIndex: number | null
  riderMassKg: number
  bikeMassKg: number
  cda: number
  uprightCdaDelta: number
  crr: number
  temperatureC: number
  altitudeM: number
  wetsuit: boolean
  openWaterPenaltySec: number
  spinoutKmh: number
  climbBoost: number
  bikeIf: number | null
  t1Sec: number
  t2Sec: number
  carbsPerHourBike: number
  carbsPerHourRun: number
  sweatRateLPerHour: number | null
  sweatSodiumMgPerL: number
  calibration: LegCalibration
}

export type LegCalibration = { swim: number; bike: number; run: number }

export type BikeSegmentResult = CourseSegment & {
  powerW: number
  speedKmh: number
  timeSec: number
  cda: number
  /** Cumulative elapsed time at segment end (bike leg only). */
  cumTimeSec: number
}

export type BikeResult = {
  timeSec: number
  avgPowerW: number
  normalizedPowerW: number
  intensityFactor: number
  tss: number
  avgSpeedKmh: number
  /** Flat-road target power (before climb/descent modulation). */
  basePowerW: number
  segments: BikeSegmentResult[]
  sections: PacingSection[]
}

export type RunKmResult = {
  km: number
  startM: number
  lengthM: number
  gradePct: number
  paceSecPerKm: number
  timeSec: number
  cumTimeSec: number
  eleStartM: number
  eleEndM: number
}

export type RunResult = {
  timeSec: number
  avgPaceSecPerKm: number
  /** Flat, fresh target pace before fade/grade. */
  basePaceSecPerKm: number
  fraction: number
  fadePct: number
  kms: RunKmResult[]
}

export type SwimResult = {
  timeSec: number
  paceSecPer100m: number
}

/** A merged stretch with one target (used for the chart + device push). */
export type PacingSection = {
  kind: 'climb' | 'flat' | 'descent'
  startM: number
  endM: number
  gradePct: number
  timeSec: number
  /** Bike: watts. Run: s/km. */
  target: number
}

export type ScenarioKey = 'optimistic' | 'likely' | 'conservative'

export type Prediction = {
  swim: SwimResult
  t1Sec: number
  bike: BikeResult
  t2Sec: number
  run: RunResult
  totalSec: number
}

export type FuelHour = {
  hour: number
  /** Dominant discipline during this hour. */
  leg: CourseLeg | 'mixed'
  carbsG: number
  fluidMl: number
  sodiumMg: number
}

export type FuelPlan = {
  hours: FuelHour[]
  totalCarbsG: number
  totalFluidMl: number
  totalSodiumMg: number
  sweatRateLPerHour: number
  notes: string[]
}

export type SensitivityItem = {
  key: string
  label: string
  savedSec: number
}

export type BacktestLeg = {
  /** Uncalibrated model output. */
  predictedSec: number
  /** Model output with the (in-sample) learned per-leg calibration. */
  calibratedSec?: number
  actualSec: number | null
}

export type BacktestRow = {
  raceId: number
  raceName: string
  raceDate: string
  distance: RaceDistanceKey
  swim: BacktestLeg
  t1: BacktestLeg
  bike: BacktestLeg
  t2: BacktestLeg
  run: BacktestLeg
  total: BacktestLeg
  actualSource: ActualSplits['source'] | null
  courseSource: { bike: CourseSource; run: CourseSource }
}

export type PredictionResponse = {
  race: { id: number; name: string; distance: RaceDistanceKey; raceDate: string; location: string | null }
  isPast: boolean
  inputs: PredictorInputs
  /** Where each threshold came from (metrics, override, race-time, detected). */
  provenance: Record<string, string>
  courses: { bike: CourseProfile; run: CourseProfile; swimM: number }
  scenarios: Record<ScenarioKey, Prediction>
  fuel: FuelPlan
  sensitivity: SensitivityItem[]
  calibration: { factors: LegCalibration; basedOn: string[]; applied: boolean }
  backtest: BacktestRow[]
  settings: PredictorSettings
  integrations: {
    durability: 'available' | 'unavailable'
    thresholdSuggestions: Array<{ kind: string; value: number; unit: string; label: string }>
  }
  warnings: string[]
}
