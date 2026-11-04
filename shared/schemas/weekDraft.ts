import type { CheckNote, CheckSummary, WorkoutIntent } from '../workout/check'
import type { WorkoutSpec } from '../workout/spec'
import type { PlanSessionType, SessionTarget } from './plan'

/**
 * A drafted week (table plan_week_drafts). Sessions carry the checked workout:
 * `workoutText` is what gets pushed; `fixes` / `problems` are the checker's
 * notes, shown to the athlete before they accept.
 */

export type WeekDraftSession = {
  sessionKey: string
  /** Session changes only: the plan session this one replaces (same key kept, so pushes update in place). */
  replacesKey: string | null
  dayOfWeek: number
  date: string
  slot: 'am' | 'pm'
  type: PlanSessionType
  title: string
  description: string | null
  durationMin: number
  intent: WorkoutIntent
  spec: WorkoutSpec | null
  workoutText: string | null
  /** For sessions that come with their own target (pre-placed tests). */
  target: SessionTarget | null
  fixes: CheckNote[]
  problems: CheckNote[]
  workoutSummary: CheckSummary | null
}

export type WeekDraftSummary = {
  /** 'week': a whole planned week. 'edit': changes to individual sessions. */
  kind: 'week' | 'edit'
  weekOf: string
  targetMinutes: number | null
  minutes: number
  estLoad: number
  hardDays: number
  byDay: string[]
  /** Plan-rule issues (stacking, hard days, caps) for the whole week. */
  issues: Array<{ severity: 'hard' | 'soft'; message: string }>
  /** Whether a second AI pass was spent fixing problems. */
  retried: boolean
  /** Sunday re-plan (docs/plans/sunday-replan.md): drafted by the scheduled task from last week's review. */
  trigger?: 'sunday'
  /** Plain-language reasons shown in the email and the Plan page banner. */
  why?: string[]
  /** The plan week whose review the draft was based on. */
  reviewWeek?: number
}

export type ApiWeekDraft = {
  id: number
  planId: number
  weekNumber: number
  status: 'draft' | 'accepted' | 'discarded'
  source: 'app' | 'coach'
  context: string | null
  rationale: string | null
  sessions: WeekDraftSession[]
  summary: WeekDraftSummary
  createdAt: string
}
