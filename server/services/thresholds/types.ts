import type { Confidence, ThresholdMetric } from './math'
import type { TrackFix } from '~~/shared/track/fix'

export type EvidenceActivity = {
  externalId: string
  date: string | null
  /** What this activity contributed, e.g. "best 20 min 248 W". */
  label: string
}

export type ThresholdEvidence = {
  method: string
  /** One-line human explanation shown in the UI. */
  summary: string
  /**
   * True for every estimate derived from training (not a dedicated test):
   * hard efforts are usually submaximal, so the real value is at least this
   * good (FTP/CS/LTHR higher, CSS lower).
   */
  lowerBound: boolean
  flags: string[]
  activities: EvidenceActivity[]
  efforts: { label: string; value: string }[]
  /** Date of the newest activity behind the chosen value (YYYY-MM-DD), when known. */
  asOf?: string | null
  /** Stored value context, filled in by the detector. */
  storedValue: number | null
  storedDate: string | null
  storedAgeDays: number | null
  delta: number | null
  computedAt: string
}

export type ThresholdEstimate = {
  metric: ThresholdMetric
  value: number
  confidence: Confidence
  evidence: Omit<ThresholdEvidence, 'storedValue' | 'storedDate' | 'storedAgeDays' | 'delta' | 'computedAt'>
}

export type StoredMetrics = {
  ftpWatts?: number | null
  ftpTestDate?: string | null
  cssSecondsPer100m?: number | null
  cssTestDate?: string | null
  thresholdPacePerKmSeconds?: number | null
  maxHr?: number | null
  hrZone1Bpm?: number | null
  hrZone2Bpm?: number | null
  hrZone3Bpm?: number | null
  hrZone4Bpm?: number | null
  [k: string]: unknown
}

/** The slice of an intervals_icu_workouts row the estimators need. */
export type WorkoutLite = {
  externalId: string
  workoutDate: string | null
  sportType: string | null
  rawType: string | null
  title: string
  durationSec: number | null
  avgHr: number | null
  maxHr?: number | null
  estimatedFtp: number | null
  isTrainer: boolean | null
  isRace: boolean | null
  poolLength: number | null
  /** Track correction (runs on a 400 m track); see shared/track/fix.ts. */
  trackFix?: TrackFix | null
}
