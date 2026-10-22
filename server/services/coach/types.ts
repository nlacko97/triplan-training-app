import type { PlanSessionType, SessionTarget } from '~~/shared/schemas/plan'

/**
 * Internal types used by context → policy → apply pipeline. Kept server-side
 * so the wire format (in shared/schemas/coach.ts) stays stable even if the
 * engine changes its in-memory shape.
 */

/** A session as the policy engine and apply engine see it — merged view that
 *  includes any active overrides + schedule moves. */
export type PlanSliceSession = {
  id: number
  sessionKey: string
  weekNumber: number
  dayOfWeek: number
  scheduledDate: string // YYYY-MM-DD
  type: PlanSessionType
  title: string
  description: string | null
  durationMin: number | null
  target: SessionTarget
  source: 'plan' | 'custom'
  overridden: boolean
  /** Persisted baseline (the AI-generated row before any override) — used to
   *  compute "delta vs. baseline" load caps. Null for custom-source rows. */
  baselineDurationMin: number | null
}

export type PlanSliceWeek = {
  weekNumber: number
  phase: 'base' | 'build' | 'peak' | 'taper' | 'race' | 'recovery'
  /** Weekly volume target in minutes (plan_weeks.target_load stores minutes). */
  targetMinutes: number | null
  focus: string | null
  isRaceWeek: boolean
  weekStartDate: string
  sessions: PlanSliceSession[]
}

export type PlanSlice = {
  planId: number
  startDate: string
  endDate: string
  weeksCount: number
  weeks: PlanSliceWeek[]
  /** Map of weekNumber → race entries that occur in this week. */
  raceWeeks: Set<number>
}
