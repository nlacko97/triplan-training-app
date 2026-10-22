/**
 * Durability tracker — shared types. Dependency-free on purpose so the app
 * (stats page, DurabilityBadge) can `import type` from here without pulling
 * server code into the client bundle.
 */

export type DurabilitySport = 'bike' | 'run'

/** What "output" means for a session: bike power, run grade-adjusted speed, or raw speed. */
export type DurabilityOutputKind = 'power' | 'gap' | 'speed'

/** Best 5/20-min power once `kj` kilojoules of work were already done (0 = fresh). */
export type KjBucket = {
  kj: number
  best5: number | null
  best20: number | null
}

/** One slice of the within-session sparkline (post-warm-up moving time split evenly). */
export type DurabilitySegment = {
  /** Efficiency factor relative to the first segment, % (100 = unchanged). */
  ef: number | null
  /** Output relative to the first segment, %. */
  out: number | null
  /** Mean HR, bpm. */
  hr: number | null
}

export type DurabilityFlag =
  | 'intervals' // high variability — decoupling over-reads
  | 'hr_gaps' // <80% of moving time has HR
  | 'short_late_window' // not enough matched samples late in the session
  | 'no_altitude' // run without altitude → raw speed, not GAP
  | 'trainer'
  | 'race'

export type DurabilityMetrics = {
  status: 'ok'
  sport: DurabilitySport
  outputKind: DurabilityOutputKind
  movingSec: number
  elapsedSec: number
  warmupSec: number
  stoppedSec: number
  totalKj: number | null
  avgHr: number | null
  /** W (bike) or m/s (run). Mean over moving samples. */
  avgOutput: number | null
  /** (EF₁ − EF₂) ÷ EF₁ × 100 over post-warm-up moving halves. Positive = faded. */
  decouplingPct: number | null
  ef1: number | null
  ef2: number | null
  /** Output at matched HR, early window vs late window. pct < 0 = faded. */
  fadeAtMatchedHr: {
    hrRef: number
    earlyOutput: number
    lateOutput: number
    pct: number
  } | null
  /** HR at matched output, early vs late. bpm > 0 = drifted up. */
  hrDriftAtMatchedOutput: {
    outputRef: number
    earlyHr: number
    lateHr: number
    bpm: number
    pct: number
  } | null
  /** NP (bike) or mean output (run) in the final 25% ÷ first 25% of post-warm-up moving time. */
  durabilityIndex: { first: number; last: number; ratio: number } | null
  /** Run cadence (spm) final 25% vs first 25%. */
  cadenceFade: { first: number; last: number; pct: number } | null
  /** Bike only (needs power): best 5/20 min fresh and after 1k/2k/3k kJ. */
  kj: KjBucket[] | null
  segments: DurabilitySegment[]
  variabilityIndex: number | null
  /** Share of moving time with a valid HR sample, 0..1. */
  hrCoverage: number
  flags: DurabilityFlag[]
}

export type DurabilityUnavailable = {
  status: 'unavailable'
  reason: 'no_streams' | 'no_hr' | 'no_output' | 'too_short' | 'fetch_failed'
}

export type DurabilityRecord = DurabilityMetrics | DurabilityUnavailable

// ── API response (GET /api/stats/durability) ──────────────────────────────

export type DurabilityPoint = {
  externalId: string
  date: string
  sport: DurabilitySport
  title: string
  durationSec: number
  isTrainer: boolean
  isRace: boolean
  /** Where `decouplingPct` came from. `pending` = streams not computed yet and no payload fallback. */
  source: 'streams' | 'payload' | 'pending' | 'unavailable'
  outputKind: DurabilityOutputKind | null
  decouplingPct: number | null
  fadePct: number | null
  hrDriftBpm: number | null
  durabilityIndex: number | null
  cadenceFadePct: number | null
  totalKj: number | null
  kj: KjBucket[] | null
  /** EF relative to the first segment (%), for the sparkline. */
  efSeries: (number | null)[]
  flags: DurabilityFlag[]
}

export type DurabilityTrendPoint = {
  date: string
  sport: DurabilitySport
  /** Rolling (28-day trailing) mean decoupling, %. */
  decouplingPct: number
  n: number
}

export type DurationBucketSummary = {
  label: string
  minSec: number
  maxSec: number | null
  n: number
  medianDecouplingPct: number | null
  shareUnder5: number | null
}

export type SportSeasonSummary = {
  sport: DurabilitySport
  sessions: number
  withMetrics: number
  medianDecouplingPct: number | null
  shareUnder5: number | null
  medianFadePct: number | null
  medianHrDriftBpm: number | null
  medianDurabilityIndex: number | null
  medianCadenceFadePct: number | null
  buckets: DurationBucketSummary[]
  /** Longest session (sec) with decoupling < 5%. */
  longestDurableSec: number | null
}

export type KjFadeRow = {
  kj: number
  best5: number | null
  best20: number | null
  /** % of the fresh value. */
  pct5: number | null
  pct20: number | null
  /** externalId the best 20 came from. */
  from20: string | null
}

export type DurabilityResponse = {
  range: { days: number; from: string; to: string }
  points: DurabilityPoint[]
  trend: DurabilityTrendPoint[]
  season: {
    bike: SportSeasonSummary | null
    run: SportSeasonSummary | null
    kjFade: KjFadeRow[] | null
  }
  interpretation: string[]
  backfill: {
    pending: number
    computedThisRequest: number
    cacheAvailable: boolean
    error: string | null
  }
}

export type DurabilitySingleResponse = {
  point: DurabilityPoint | null
}
