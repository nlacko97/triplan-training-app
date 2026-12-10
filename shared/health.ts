/**
 * Types shared by the Health page and the /api/wellness/{days,insights}
 * endpoints. Pure types — no runtime imports.
 */
import type { MetricBand } from './healthBands'

export type HealthSport = 'swim' | 'bike' | 'run' | 'strength' | 'ski' | 'basketball' | 'climbing' | 'other'
export type MetricStatus = 'below' | 'normal' | 'above' | 'unknown'
export type { MetricBand }

export type DaySession = {
  /** intervals.icu external id (e.g. "i193348048") — the /activities/[id] key. */
  externalId: string
  sport: HealthSport
  title: string
  durationSec: number | null
  load: number | null
}

/** Reference values for one metric as of a day (the day itself excluded from the baseline). */
export type DayRef = {
  /** Trailing 7-day mean including the day. */
  mean7: number | null
  /** Centre of the 60 days before the day, outlier nights left out
   *  (`shared/healthBands.ts`; geometric mean for HRV). */
  base60: number | null
  /** SD on the comparison scale (log units for HRV). */
  sd60: number | null
  /** Deviation from base60 in SDs (log scale for HRV). */
  z: number | null
  /** value vs base60, in % */
  deltaPct: number | null
  /** Band in the metric's good direction (resting HR flipped). */
  band: MetricBand
}

export type HealthDay = {
  date: string
  hrv: number | null
  rhr: number | null
  sleepSec: number | null
  sleepScore: number | null
  sleepQuality: number | null
  weightKg: number | null
  vo2max: number | null
  stress: number | null
  bodyBattery: number | null
  spo2: number | null
  respiration: number | null
  steps: number | null
  mood: number | null
  motivation: number | null
  soreness: number | null
  fatigue: number | null
  notes: string | null
  ctl: number | null
  atl: number | null
  load: number
  sessions: DaySession[]
  readiness: number | null
  refs: { hrv: DayRef; rhr: DayRef; sleepSec: DayRef; sleepScore: DayRef }
  /** True when the wellness record has no vitals at all. */
  empty: boolean
}

export type HealthDaysResponse = {
  today: string
  from: string
  to: string
  /** Newest first. */
  days: HealthDay[]
  /** Metrics with at least one value anywhere in the athlete's history (drives column visibility). */
  available: Record<string, boolean>
  firstDate: string | null
}

export type TrendMetricKey = 'hrv' | 'rhr' | 'sleepSec' | 'sleepScore' | 'weightKg' | 'vo2max' | 'ctl' | 'atl'
export type TrendDirection = 'up' | 'down' | 'flat'

export type TrendPoint = { date: string; value: number | null; rolling: number | null }

export type TrendWindow = {
  days: 7 | 30 | 90 | 365
  n: number
  mean: number | null
  prevMean: number | null
  deltaAbs: number | null
  deltaPct: number | null
  /** Linear-regression slope, units per day. */
  slopePerDay: number | null
  /** Mann-Kendall Z statistic. */
  mkZ: number | null
  direction: TrendDirection
  /** True when the Mann-Kendall test is significant at ~95% (|Z| >= 1.96). */
  significant: boolean
  /** Whether the change is in the "good" direction for this metric (null when flat/unknown). */
  favourable: boolean | null
  p10: number | null
  p90: number | null
  /** Normal band: mean ± 0.75 SD of the window. */
  bandLow: number | null
  bandHigh: number | null
  best: { date: string; value: number } | null
  worst: { date: string; value: number } | null
  points: TrendPoint[]
}

export type MetricTrend = {
  key: TrendMetricKey
  label: string
  unit: string
  decimals: number
  lowerIsBetter: boolean
  latest: { date: string; value: number } | null
  windows: TrendWindow[]
}

export type InsightTone = 'positive' | 'warn' | 'info'

export type InsightConfidence = 'very likely real' | 'likely real' | 'worth watching'

/** Plain-language confidence from a test statistic (|t| or Mann-Kendall |Z|) or a correlation |r|. */
export function insightConfidence(stat: { t?: number; z?: number; r?: number; n?: number }): InsightConfidence {
  if (stat.r !== undefined) {
    const r = Math.abs(stat.r)
    return r >= 0.3 && (stat.n ?? 0) >= 60 ? 'very likely real' : r >= 0.2 ? 'likely real' : 'worth watching'
  }
  const v = Math.abs(stat.t ?? stat.z ?? 0)
  return v >= 3.5 ? 'very likely real' : v >= 2.5 ? 'likely real' : 'worth watching'
}

export type Insight = {
  id: string
  tone: InsightTone
  title: string
  /** Plain-language explanation (no test statistics: those go in `numbers`). */
  detail: string
  /** Sample size behind the claim. */
  n: number
  /** How sure the pattern is, in words: shown as "very likely real · 31 readings". */
  confidence?: InsightConfidence
  /** The exact statistics (test, statistic, window), behind "The numbers". */
  numbers?: string
  /** 0..1 ranking score. */
  strength: number
  category: 'baseline' | 'sleep' | 'load' | 'pattern' | 'fitness'
}

export type HealthInsightsResponse = {
  today: string
  range: string
  insights: Insight[]
  trends: MetricTrend[]
}
