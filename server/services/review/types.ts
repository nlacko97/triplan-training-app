/**
 * Weekly review domain types. Pure data — imported (type-only) by the plan UI
 * too, so keep this file free of runtime imports.
 */

export type ReviewSport = 'swim' | 'bike' | 'run' | 'strength' | 'other'

/** What a planned session is *for*. Everything but easy/strength is "key". */
export type SessionCategory =
  | 'race'
  | 'test'
  | 'brick'
  | 'long'
  | 'intensity'
  | 'easy'
  | 'strength'

export type PlannedIntent = 'easy' | 'moderate' | 'hard'

export type SessionStatus = 'completed' | 'partial' | 'missed' | 'pending'

export type IntensityModel = 'polarized' | 'pyramidal' | 'threshold' | 'unknown'

export type ZoneShare = { lowPct: number; midPct: number; highPct: number }

export type SessionOutcome = {
  sessionId: number
  sessionKey: string
  date: string
  dayOfWeek: number
  type: string
  title: string
  category: SessionCategory
  isKey: boolean
  intent: PlannedIntent
  plannedRpe: number | null
  plannedMin: number
  actualMin: number | null
  status: SessionStatus
  /** Where the status came from: a manual log, a reconciliation match, or neither. */
  source: 'log' | 'match' | 'none'
  matchStatus: string | null
  workoutIds: string[]
  /** RPE the athlete logged (session log first, then the synced workout). */
  actualRpe: number | null
  /** Zone split of the matched workout(s), when zone data exists. */
  zones: ZoneShare | null
  /** Easy session ridden/run too hard (zone time or RPE). */
  intensityCreep: boolean
}

export type ComplianceBucket = {
  planned: number
  completed: number
  partial: number
  missed: number
  pending: number
  /** (completed + 0.5 × partial) / (planned − pending), 0–100; null when nothing was due. */
  pct: number | null
}

export type SportVolume = {
  sport: ReviewSport
  plannedMin: number
  actualMin: number
  actualLoad: number
}

export type ExtraWorkout = {
  workoutId: string
  date: string
  sport: ReviewSport
  title: string
  durationMin: number
  load: number | null
}

export type RpeMismatch = {
  sessionKey: string
  title: string
  date: string
  kind: 'easy_too_hard' | 'hard_too_easy'
  plannedRpe: number | null
  actualRpe: number
}

export type FatigueStatus =
  | 'fresh'
  | 'balanced'
  | 'productive'
  | 'fatigued'
  | 'overreaching'
  | 'unknown'

export type FatigueSummary = {
  ctlStart: number | null
  ctlEnd: number | null
  atlStart: number | null
  atlEnd: number | null
  tsbStart: number | null
  tsbEnd: number | null
  /** ATL change across the week, in %. */
  atlChangePct: number | null
  hrvStatus: 'below' | 'normal' | 'above' | 'unknown'
  hrvDeltaPct: number | null
  restingHrStatus: 'below' | 'normal' | 'above' | 'unknown'
  readinessScore: number | null
  status: FatigueStatus
}

export type WeeklyReviewMetrics = {
  version: 1
  planId: number
  weekNumber: number
  weekStartDate: string
  weekEndDate: string
  phase: string
  isRaceWeek: boolean
  /** True once the whole week is in the past (as of `asOf`). */
  complete: boolean
  asOf: string
  volume: {
    targetMin: number | null
    plannedMin: number
    /** Planned minutes of sessions already due (date ≤ asOf); basis for compliance. */
    plannedDueMin: number
    actualMin: number
    /** actual ÷ planned, 0–100+ (null when nothing planned). */
    compliancePct: number | null
    plannedLoad: number
    actualLoad: number
    loadCompliancePct: number | null
  }
  bySport: SportVolume[]
  compliance: {
    overall: ComplianceBucket
    key: ComplianceBucket
    easy: ComplianceBucket
    byCategory: Partial<Record<SessionCategory, ComplianceBucket>>
  }
  sessions: SessionOutcome[]
  extras: ExtraWorkout[]
  intensity: {
    /** Minutes of zone data behind the split (power > HR > pace per workout). */
    zoneMinutes: number
    actual: ZoneShare | null
    actualModel: IntensityModel
    planned: ZoneShare | null
    plannedModel: IntensityModel
    easyCreepSessions: number
  }
  rpe: {
    mismatches: RpeMismatch[]
    avgEasyRpe: number | null
    avgKeyRpe: number | null
  }
  fatigue: FatigueSummary
  checkin: { sleep: number | null; soreness: number | null; motivation: number | null } | null
}

export type FindingSeverity = 'positive' | 'info' | 'warn'

export type ReviewFinding = {
  id: string
  severity: FindingSeverity
  title: string
  detail: string
  recommendation: string
}

export type WeeklyReview = {
  metrics: WeeklyReviewMetrics
  findings: ReviewFinding[]
}

/** API DTO for GET /api/plan/review/[weekNumber] and POST /run. */
export type WeeklyReviewDto = WeeklyReview & {
  planId: number
  weekNumber: number
  persisted: boolean
  createdAt: string | null
  /** Ready-made coach prompt summarising the findings. */
  coachPrompt: string
}

/* ─────────────────────────────── Reflow ─────────────────────────────── */

export type ReflowItem =
  | {
      kind: 'move'
      sessionId: number
      title: string
      category: SessionCategory
      durationMin: number
      fromDate: string
      toDate: string
      /** Easy session the key session replaces on `toDate` (soft-deleted). */
      replaces: { sessionId: number; title: string; durationMin: number | null } | null
      reason: string
    }
  | {
      kind: 'drop'
      sessionId: number
      title: string
      category: SessionCategory
      durationMin: number
      fromDate: string
      reason: string
    }

/** Mirrors the coach action union subset the reflow emits. */
export type ReflowAction =
  | { type: 'move_session'; sessionId: number; newDate: string; reason: string }
  | { type: 'delete_session'; sessionId: number; reason: string }

export type ReflowProposal = {
  planId: number
  weekNumber: number
  asOf: string
  signature: string
  items: ReflowItem[]
  actions: ReflowAction[]
  remainingPlannedMin: number
  remainingAfterMin: number
  capMin: number
  summary: string
}

/* ───────────────────────── Tier 3 adherence signals ───────────────────── */

export type ReviewSignals = {
  weeksReviewed: number
  signals: string[]
  stats: {
    avgVolumeCompliancePct: number | null
    keyCompliancePct: number | null
    easyCreepWeeks: number
    thresholdWeeks: number
  }
}
