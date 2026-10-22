/** Normalized per-day Garmin wellness (garmin_daily.payload). Durations in seconds. */
export type GarminDay = {
  date: string
  restingHr: number | null
  minHr: number | null
  maxHr: number | null
  sleep: {
    durationSec: number | null
    deepSec: number | null
    lightSec: number | null
    remSec: number | null
    awakeSec: number | null
    score: number | null
    scoreQualifier: string | null
    awakeCount: number | null
    avgSleepStress: number | null
    avgRespiration: number | null
    avgHr: number | null
    /** Garmin's sleep need for the night, minutes (baseline + HRV/training adjustments). */
    needMin: number | null
    needBaselineMin: number | null
    needFeedback: string | null
  } | null
  hrv: {
    lastNightAvg: number | null
    lastNight5MinHigh: number | null
    weeklyAvg: number | null
    status: string | null
    /** Garmin's personal balanced band. */
    baselineLow: number | null
    baselineHigh: number | null
  } | null
  bodyBattery: { min: number | null; max: number | null; charged: number | null; drained: number | null; end: number | null } | null
  stress: { avg: number | null; max: number | null; qualifier: string | null; highPct: number | null; restPct: number | null } | null
  respiration: { avg: number | null; min: number | null; max: number | null } | null
  intensityMinutes: { moderate: number | null; vigorous: number | null } | null
  steps: number | null
  weightKg: number | null
}
