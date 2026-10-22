/**
 * Shape that crosses the client/server boundary for activities. Server-side
 * `Activity` in `server/services/sync/normalize.ts` is the source of truth;
 * this re-exports the fields the UI actually reads.
 */

export type SportType = 'swim' | 'bike' | 'run' | 'strength' | 'ski' | 'basketball' | 'climbing' | 'other'

export type ApiActivity = {
  id: number
  externalId: string
  source: 'intervals.icu'
  sport: SportType
  rawSport: string | null
  title: string
  description: string | null
  date: string
  startTime: string | null
  durationSec: number | null
  movingTimeSec: number | null
  elapsedTimeSec: number | null
  distanceM: number | null
  elevationGainM: number | null
  avgHr: number | null
  maxHr: number | null
  hrLoad: number | null
  avgPower: number | null
  weightedAvgPower: number | null
  powerLoad: number | null
  avgSpeed: number | null
  paceSecondsPerKm: number | null
  gradeAdjustedPaceSecondsPerKm: number | null
  avgCadence: number | null
  trainingLoad: number | null
  intensity: number | null
  atl: number | null
  ctl: number | null
  tsb: number | null
  calories: number | null
  perceivedExertion: number | null
  feel: number | null
  isRace: boolean | null
  isTrainer: boolean | null
  device: string | null
  sourceApp: string | null
  syncedAt: string
  /** Title of the planned structured workout this activity is linked to (activity_workout_links). */
  linkedWorkoutTitle?: string | null
}

export type ApiWellness = {
  date: string
  readiness: number | null
  sleepScore: number | null
  sleepDurationSec: number | null
  restingHr: number | null
  hrvRmssd: number | null
  stress: number | null
  bodyBattery: number | null
  spo2: number | null
  respiration: number | null
  weightKg: number | null
  /** intervals.icu scale: 1 = Great, 2 = Good, 3 = OK, 4 = Grumpy. */
  mood: number | null
  motivation: number | null
  soreness: number | null
  fatigue: number | null
  steps: number | null
  notes: string | null
  syncedAt: string
}

export const SPORT_LABELS: Record<SportType, string> = {
  swim: 'Swim',
  bike: 'Bike',
  run: 'Run',
  strength: 'Strength',
  ski: 'Ski',
  basketball: 'Basketball',
  climbing: 'Climbing',
  other: 'Other',
}


