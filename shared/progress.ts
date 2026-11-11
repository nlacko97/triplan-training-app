/**
 * Progress page ("am I getting fitter?"): wire types for /api/progress,
 * /api/progress/curves and /api/progress/annotations. Pure types + a few
 * formatting-free helpers, safe to import in the app.
 *
 * Everything here is OWNER-ONLY. Never return any of it from a friend-facing
 * endpoint: annotations carry illness/injury notes, the clouds carry HR.
 */

/* ── Annotations (<TimelineMarkers>) ─────────────────────────────────── */

export type AnnotationKind = 'race' | 'test' | 'threshold' | 'illness' | 'injury' | 'travel'

export type Annotation = {
  date: string
  /** Last day for multi-day items (travel, illness), else null. */
  end: string | null
  kind: AnnotationKind
  label: string
  /** intervals external id when the marker is one activity. */
  activityId: string | null
}

export type PhaseBand = { start: string; end: string; phase: string }

export type AnnotationsResponse = { markers: Annotation[]; phases: PhaseBand[] }

/* ── Threshold history ───────────────────────────────────────────────── */

export type ThresholdKey = 'ftp' | 'runPace' | 'css' | 'lthrRun'

/** One step of a step line: `value` holds from `date` until the next step. */
export type ThresholdStep = { date: string; value: number; source: string }

export type ThresholdSeries = Record<ThresholdKey, ThresholdStep[]>

/* ── Efficiency cloud ────────────────────────────────────────────────── */

export type EffSport = 'run' | 'bike'

/** One steady session: x = pace (s/km, GAP) for runs or watts for rides, y = average HR. */
export type EffPoint = {
  externalId: string
  date: string
  title: string
  x: number
  hr: number
  durationMin: number
  /** Group key (YYYY-MM or a block label) this point belongs to. */
  group: string
  /** Counted in the fit. False = shown hollow (heat, trainer offset…). */
  used: boolean
  /** Why a shown point is left out of the fit, or a caveat. */
  flag: string | null
  trainer?: boolean
}

export type EffGroup = {
  key: string
  label: string
  from: string
  to: string
  n: number
  /** Line HR = hrAtRef + slope × (x − refX), drawn over [xMin, xMax]. */
  hrAtRef: number
  xMin: number
  xMax: number
  /** x the group would hold at refHr (pace s/km or watts): the "same heart rate" read. */
  xAtRefHr: number
}

export type EffCloud = {
  sport: EffSport
  points: EffPoint[]
  groups: EffGroup[]
  /** Pooled within-group slope, bpm per unit x. */
  slope: number
  slopeSource: 'fit' | 'default'
  refHr: number
  refX: number
  /** HR band used to pick sessions. */
  band: { lo: number; hi: number }
  /** One plain sentence on what moved, null with too little data. */
  sentence: string | null
  /** The filters, for the "How this is picked" note. */
  filters: string[]
}

/** Monthly marker on a small multiple (x at the fixed HR, best 20′, CSS…). */
export type MonthPoint = { month: string; value: number; n: number; activityId?: string | null }

/* ── Small multiples ─────────────────────────────────────────────────── */

export type SeriesPoint = { date: string; value: number }

export type ProgressResponse = {
  today: string
  firstDate: string | null
  thresholds: ThresholdSeries
  bike: {
    /** Watts at refHr per month, from the bike cloud. (Best 20′ per month comes from /api/progress/curves.) */
    powerAtHr: MonthPoint[]
    /** Which rides powerAtHr and the default cloud use (indoor and outdoor don't compare). */
    powerAtHrSource: 'indoor' | 'outdoor'
    cloud: EffCloud | null
  }
  run: {
    /** GAP pace (s/km) at refHr per month, from the run cloud. */
    paceAtHr: MonthPoint[]
    cloud: EffCloud | null
  }
  swim: {
    /** Working pace s/100 m per month: median of the faster half of freestyle lengths. */
    workingPace: MonthPoint[]
  }
  engine: {
    ctl: SeriesPoint[]
    vo2max: SeriesPoint[]
    /** Weekly mean resting HR. */
    restingHr: SeriesPoint[]
  }
  annotations: AnnotationsResponse
  intensity: IntensityResponse | null
}

/* ── Curves through time ─────────────────────────────────────────────── */

export type CurveSport = 'bike' | 'run'

export type CurveLine = {
  id: 'season' | 'lastSeason' | 'allTime'
  label: string
  /** Per x: watts (bike) or seconds for the distance (run); null when no effort. */
  values: Array<number | null>
  activityIds: Array<string | null>
}

export type CurveHeatRow = {
  month: string
  /** Per x: % of the all-time best (0–100), null when no effort that month. */
  pct: Array<number | null>
  values: Array<number | null>
}

export type CurveSet = {
  sport: CurveSport
  /** Seconds (bike) or metres (run), ascending. */
  xs: number[]
  lines: CurveLine[]
  heat: CurveHeatRow[]
  /** Short provenance line. */
  source: string
}

export type CurvesResponse = { bike: CurveSet | null; run: CurveSet | null }

/* ── Weekly intensity mix ────────────────────────────────────────────── */

export type IntensityWeek = {
  weekStart: string
  /** Minutes below LT1 / between / above LT2. */
  low: number
  mid: number
  high: number
  /** Sessions that had no usable zone data. */
  unzoned: number
  phase: string | null
  /** Intended share from the plan phase (0–1), null when no phase. */
  target: { low: number; mid: number; high: number } | null
}

export type IntensityResponse = { weeks: IntensityWeek[]; note: string }

/* ── Helpers ─────────────────────────────────────────────────────────── */

export const PROGRESS_RANGES = ['12w', '6m', '1y', 'all'] as const
export type ProgressRange = (typeof PROGRESS_RANGES)[number]

/** First date of a range ending `today`; 'all' returns `firstDate`. */
export function rangeStart(range: ProgressRange, today: string, firstDate: string | null): string {
  const t = Date.parse(`${today}T00:00:00Z`)
  const days = range === '12w' ? 84 : range === '6m' ? 183 : range === '1y' ? 365 : null
  if (days === null) return firstDate ?? new Date(t - 730 * 86_400_000).toISOString().slice(0, 10)
  const from = new Date(t - days * 86_400_000).toISOString().slice(0, 10)
  return firstDate && firstDate > from ? firstDate : from
}

/** Value of a step series on a date (carried forward), null before the first step. */
export function stepValueAt(steps: ThresholdStep[], date: string): number | null {
  let v: number | null = null
  for (const s of steps) {
    if (s.date > date) break
    v = s.value
  }
  return v
}
