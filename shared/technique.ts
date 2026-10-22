/**
 * Technique & efficiency: wire types for /api/technique and
 * /api/technique/activity. Pure types, safe to import in the app.
 */

export type FormMetricKey = 'gct' | 'vo' | 'vr' | 'step' | 'cadence' | 'balance'

/** One run with Garmin running dynamics. */
export type RunFormRow = {
  externalId: string
  date: string
  title: string
  distanceKm: number
  durationMin: number
  /** Grade-adjusted pace when known, else raw pace, s/km. */
  paceSecPerKm: number
  avgHr: number | null
  cadence: number | null
  gctMs: number | null
  /** Left-foot share of ground contact, %. */
  balancePct: number | null
  voMm: number | null
  vrPct: number | null
  stepM: number | null
  power: number | null
  /** intervals.icu efficiency factor (GAP speed ÷ HR), m/min per bpm. */
  ef: number | null
  /** Run power ÷ speed, J/m. Lower = cheaper running. */
  costJPerM: number | null
}

/** Mean value of a metric above/below what the athlete's own pace regression predicts. */
export type PaceAdjusted = {
  metric: FormMetricKey
  /** Fit on all dynamics runs: metric = intercept + slope × (pace in min/km). */
  slopePerMinKm: number
  intercept: number
  r2: number
  /** SD of the residuals: the natural "same as usual" band. */
  residualSd: number
  n: number
  /** Predicted metric at reference paces (s/km → value). */
  atPace: { paceSecPerKm: number; value: number }[]
  /** Mean residual by window (negative GCT/VO/VR = better; positive step/cadence = better). */
  recent: { days: number; meanResidual: number | null; n: number }
  previous: { days: number; meanResidual: number | null; n: number }
}

export type FormSeriesPoint = { weekStart: string; n: number; [k: string]: number | string | null }

/** First-third vs last-third change within one run, from per-km laps. */
export type RunDrift = {
  laps: number
  gctPct: number | null
  voPct: number | null
  stepPct: number | null
  cadencePct: number | null
  hrPct: number | null
  pacePct: number | null
}

export type TechniqueInsight = {
  id: string
  sport: 'run' | 'swim' | 'bike' | 'all'
  tone: 'positive' | 'warn' | 'info'
  title: string
  detail: string
  n: number
  strength: number
}

export type SwimRow = {
  externalId: string
  date: string
  title: string
  poolLengthM: number
  /** Freestyle strokes per 50 m (pool-length independent). */
  strokesPer50: number
  secPer50: number
  /** Strokes per 50 m + seconds per 50 m. */
  swolf50: number
  /** Distance per stroke, m. */
  strokeLengthM: number
  strokeRate: number | null
  paceSecPer100: number | null
  lengths: number
}

export type BikeRow = {
  externalId: string
  date: string
  title: string
  durationMin: number
  avgPower: number | null
  avgHr: number | null
  cadence: number | null
  ef: number | null
  decoupling: number | null
  tempC: number | null
  isTrainer: boolean
}

export type DeviceWeek = {
  weekStart: string
  sessions: number
  /** Mean Garmin aerobic / anaerobic training effect of sessions that week. */
  teAerobic: number | null
  teAnaerobic: number | null
  hardSessions: number
}

export type SweatRow = {
  externalId: string
  date: string
  sport: string
  title: string
  durationMin: number
  sweatMl: number
  mlPerHour: number
  tempC: number | null
  avgHr: number | null
}

export type TechniqueResponse = {
  today: string
  windowDays: number
  run: {
    rows: RunFormRow[]
    totalRuns: number
    /** First date with dynamics (null = none recorded). */
    dynamicsSince: string | null
    adjusted: PaceAdjusted[]
    weekly: FormSeriesPoint[]
    balance: { meanPct: number; sdPct: number; n: number } | null
    drift: { externalId: string; date: string; title: string; drift: RunDrift }[]
  }
  swim: { rows: SwimRow[] }
  bike: { rows: BikeRow[] }
  device: { weeks: DeviceWeek[] }
  sweat: { rows: SweatRow[]; medianMlPerHour: number | null }
  insights: TechniqueInsight[]
}

/** Per-activity form card payload (runs). */
export type ActivityFormResponse = {
  externalId: string
  /** This run's dynamics plus how they compare to the athlete's pace-adjusted norm. */
  metrics: {
    key: FormMetricKey
    label: string
    unit: string
    value: number | null
    /** What the athlete's own pace regression predicts at this run's pace. */
    expected: number | null
    /** value − expected. */
    delta: number | null
    /** 'better' | 'worse' | 'same' relative to the norm. */
    verdict: 'better' | 'worse' | 'same' | null
  }[]
  /** Per-km dynamics (from FIT laps). */
  laps: {
    km: number
    paceSecPerKm: number | null
    hr: number | null
    cadence: number | null
    gctMs: number | null
    voMm: number | null
    stepM: number | null
    power: number | null
  }[]
  drift: RunDrift | null
  /** Runs (with dynamics) behind the comparison. */
  baselineRuns: number
  device: {
    trainingEffectAerobic: number | null
    trainingEffectAnaerobic: number | null
    estSweatLossMl: number | null
    avgRespirationBpm: number | null
    avgTempC: number | null
  }
}
