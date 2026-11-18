/**
 * Activity-detail wire types — dependency-free on purpose so the app can
 * `import type` them (like durability/types.ts) without dragging server code
 * into the client bundle.
 */
import type { Activity } from '../sync/normalize'
import type { TrackSessionSummary } from '~~/shared/track/fix'

/** Per-lap / per-split statistics. Every pace or speed here is MOVING. */
export type LapStats = {
  /** Seconds actually moving (stopped samples and recording gaps excluded). */
  movingSec: number | null
  elapsedSec: number
  distanceM: number | null
  avgPower: number | null
  /** Normalized / weighted power (intervals.icu `weighted_average_watts`). */
  np: number | null
  avgHr: number | null
  maxHr: number | null
  /** distance ÷ moving time, m/s. */
  avgSpeed: number | null
  /** Grade-adjusted speed, m/s (runs). */
  gapSpeed: number | null
  avgCadence: number | null
  /** Net altitude change end − start, m (NOT gain — gain over-reads on noisy altitude). */
  elevDeltaM: number | null
}

export type ReplayLap = {
  /** Elapsed seconds (relative to the first sample) the lap starts / ends. */
  start: number
  end: number
  /** intervals.icu interval type (WORK / RECOVERY / …) or 'SPLIT'. */
  type: string
  label: string | null
  distanceM: number | null
  source: 'intervals' | 'splits'
  stats: LapStats | null
}

export type Split = LapStats & {
  n: number
  /** Elapsed seconds since the first sample. */
  start: number
  end: number
}

/** Best efforts in this activity, from full-resolution streams. */
export type PeakEfforts = {
  /** Best mean power for a window (bike). */
  power: { secs: number; watts: number }[]
  /** Fastest elapsed time over a distance (run/swim). */
  distance: { meters: number; secs: number }[]
}

export type ZoneBandWire = { low: number; high: number | null; label: string }

export type StreamsResponse = {
  sampleRate: number
  totalSeconds: number
  time: number[]
  power: number[] | null
  heartrate: number[] | null
  altitude: number[] | null
  cadence: number[] | null
  velocity: number[] | null
  /** Cumulative metres, sample-aligned with `time` (null if unknowable). */
  distance: number[] | null
  latlng: [number, number][] | null
  /** intervals.icu intervals (or km splits), in elapsed seconds, with stats. */
  laps: ReplayLap[]
  splits: Split[]
  splitDistM: number
  peaks: PeakEfforts
  /** Session maxima from full-resolution streams (cadence as recorded: per foot on most run files). */
  maxima: { power: number | null; cadence: number | null; speed: number | null }
  /**
   * Run only: moving seconds in the app's own pace zones (Settings → Metrics),
   * slow → fast. `low`/`high` are sec/km (fast end / slow end, null = open).
   */
  paceZones: { name: string; low: number; high: number | null; secs: number }[] | null
  /** Moving seconds in the app's HR zones (Settings → Metrics), low → high bpm; null without HR or zones. */
  hrZones: { name: string; low: number; high: number | null; secs: number }[] | null
  zones: {
    ftp: number | null
    maxHr: number | null
    thresholdPace: number | null
  }
}

/** The planned session this activity fulfilled (reconciliation engine). */
export type ActivityPlanMatch = {
  title: string
  type: string
  durationMin: number | null
  scheduledDate: string
  weekNumber: number
  status: string
  confidence: number | null
  target: {
    zone?: string
    power?: string
    pacePerKm?: string
    heartRate?: string
    distanceKm?: number
    rpe?: number
    intervals?: string
  }
}

/** Extra fields lifted from the raw intervals.icu payload for the detail page. */
export type ActivityExtras = {
  kj: number | null
  variabilityIndex: number | null
  avgTempC: number | null
  minTempC: number | null
  maxTempC: number | null
  carbsUsedG: number | null
  poolLengthM: number | null
  lengths: number | null
  lapCount: number | null
  coastingSec: number | null
  /** intervals.icu threshold pace for this sport, m/s. */
  thresholdSpeed: number | null
  /** Zone upper bounds as configured on intervals.icu at the time. */
  powerZonesPct: number[] | null
  hrZonesBpm: number[] | null
  /** e.g. ["3x 9m58s 209w", "2x 4m52s 215w"]. */
  intervalSummary: string[] | null
  /** FTP change this session triggered (intervals.icu achievement). */
  ftpUp: { watts: number; delta: number | null } | null
  powerMeter: string | null
  stops: number | null
  /** Device-vs-intervals elevation (populated by the data layer when available). */
  elevationLossM: number | null
  elevationSource: 'device' | 'intervals' | null
  elevationGainIntervalsM: number | null
}

export type ActivityDetail = Activity & { id: number }

export type ActivityDetailResponse = {
  activity: ActivityDetail
  extras: ActivityExtras
  planMatch: ActivityPlanMatch | null
  /** Run on a 400 m track: laps, lane and the corrected distance (shared/track/fix.ts). */
  trackSession: TrackSessionSummary | null
}
