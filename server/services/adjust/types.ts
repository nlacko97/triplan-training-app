import type { CoachAction } from '~~/shared/schemas/coach'
import type { PlanSessionType, SessionTarget } from '~~/shared/schemas/plan'

/**
 * Daily readiness adjustment — wire + engine types. Kept free of Nitro / DB
 * imports so the Home card can `import type` them directly.
 */

export type ReadinessLight = 'green' | 'amber' | 'red'

/** `info` = context only (no points); `ok` = checked and fine. */
export type SignalLevel = 'ok' | 'info' | 'amber' | 'red'

export type SignalKey = 'hrv' | 'rhr' | 'sleep' | 'tsb' | 'ramp' | 'rpe' | 'checkin' | 'data'

export type RationaleItem = {
  key: SignalKey
  level: SignalLevel
  /** Contribution to the day's score (0 for ok/info). */
  points: number
  /** Full bullet with the actual numbers. */
  text: string
  /** Compact fragment for the one-line "why" (e.g. "HRV −14% vs 60-day baseline"). */
  short: string | null
}

export type SessionIntensity = 'hard' | 'moderate' | 'easy' | 'rest'

export type AdjustSession = {
  id: number
  sessionKey: string
  weekNumber: number
  scheduledDate: string
  type: PlanSessionType
  title: string
  description: string | null
  durationMin: number | null
  target: SessionTarget
  source: 'plan' | 'custom'
  intensity: SessionIntensity
  isLong: boolean
  /** Already logged / matched to a synced workout today. */
  done: boolean
}

export type ProposalKind = 'none' | 'downgrade' | 'shorten' | 'rest' | 'swap'

export type ProposalMove = {
  sessionId: number
  title: string
  fromDate: string
  toDate: string
}

export type AdjustProposal = {
  /** Stable hash of (date, actions) — the client echoes it on apply so the
   *  server never applies a proposal the athlete didn't see. */
  id: string
  kind: ProposalKind
  /** Short label for the adjusted card (e.g. "Z2, same 60′"). */
  headline: string
  /** One sentence explaining the change. */
  summary: string
  keySessionId: number | null
  /** Coach-pipeline actions (update_session / move_session). Empty for `none`. */
  actions: CoachAction[]
  /** Today's sessions as they'd look after applying. */
  adjustedToday: AdjustSession[]
  moves: ProposalMove[]
  policy: { approved: boolean; warnings: string[]; violations: string[] }
}

export type ReadinessMetrics = {
  hrvDeltaPct: number | null
  hrv7d: number | null
  hrvBaseline: number | null
  rhrDeltaPct: number | null
  rhr7d: number | null
  rhrBaseline: number | null
  sleepHours: number | null
  sleepScore: number | null
  ctl: number | null
  atl: number | null
  tsb: number | null
  ramp7d: number | null
  rpeYesterday: number | null
  rpe3dAvg: number | null
}

export type ReadinessAssessment = {
  date: string
  status: ReadinessLight
  points: number
  rationale: RationaleItem[]
  /** "HRV −14% vs 60-day baseline · TSB −22 · RPE 8 yesterday" */
  whyLine: string
  stale: {
    hasWellness: boolean
    isStale: boolean
    asOfDate: string | null
    daysStale: number
    /** HRV/RHR/sleep dropped from scoring because the data is too old. */
    wellnessIgnored: boolean
  }
  metrics: ReadinessMetrics
  todaySessions: AdjustSession[]
  proposal: AdjustProposal
}

export type ReadinessDayState = 'pending' | 'applied' | 'dismissed'

export type ReadinessTodayResponse = ReadinessAssessment & {
  state: ReadinessDayState
  adjustmentId: number | null
  appliedAt: string | null
  hasPlan: boolean
}
