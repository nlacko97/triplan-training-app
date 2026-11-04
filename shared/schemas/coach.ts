import { z } from 'zod'
import { DAY_NAMES, sessionTargetSchema, sessionTypeSchema, type PlanSessionType } from './plan'

/**
 * AI Coach domain — single source of truth for request/response shapes,
 * action schemas, and policy verdicts. Used by both Nitro endpoints and the
 * Vue UI.
 *
 * Two key design choices vs. v2:
 *   1. Actions reference existing sessions by their numeric `sessionId`
 *      (the `plan_sessions.id` PK), not the legacy `session_id + week_number`
 *      composite. Cleaner, fewer bugs.
 *   2. `add_session` is the only action that creates a row — it carries the
 *      full session payload + a week/day to land on.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isoDateString = z.string().regex(ISO_DATE, 'Use YYYY-MM-DD')

/* ────────────────────────────── Action union ──────────────────────────── */

const moveSessionSchema = z.object({
  type: z.literal('move_session'),
  sessionId: z.number().int().positive(),
  newDate: isoDateString,
  reason: z.string().min(2).max(280),
})

const updateChangesSchema = z
  .object({
    type: sessionTypeSchema.optional(),
    title: z.string().min(2).max(120).optional(),
    description: z.string().max(800).nullable().optional(),
    durationMin: z.number().int().min(0).max(600).nullable().optional(),
    target: sessionTargetSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No changes specified.' })

const updateSessionSchema = z.object({
  type: z.literal('update_session'),
  sessionId: z.number().int().positive(),
  changes: updateChangesSchema,
  reason: z.string().min(2).max(280),
})

const addSessionSchema = z.object({
  type: z.literal('add_session'),
  weekNumber: z.number().int().min(1).max(60),
  dayOfWeek: z.number().int().min(1).max(7),
  sessionType: sessionTypeSchema,
  title: z.string().min(2).max(120),
  description: z.string().max(800).nullable().optional(),
  durationMin: z.number().int().min(0).max(600).nullable().optional(),
  target: sessionTargetSchema.optional(),
  reason: z.string().min(2).max(280),
})

const deleteSessionSchema = z.object({
  type: z.literal('delete_session'),
  sessionId: z.number().int().positive(),
  reason: z.string().min(2).max(280),
})

const resetSessionSchema = z.object({
  type: z.literal('reset_session'),
  sessionId: z.number().int().positive(),
  reason: z.string().min(2).max(280),
})

export const coachActionSchema = z.discriminatedUnion('type', [
  moveSessionSchema,
  updateSessionSchema,
  addSessionSchema,
  deleteSessionSchema,
  resetSessionSchema,
])

export type CoachAction = z.infer<typeof coachActionSchema>
export type CoachActionType = CoachAction['type']

export const COACH_ACTION_VERBS: Record<CoachActionType, string> = {
  move_session: 'Move',
  update_session: 'Update',
  add_session: 'Add',
  delete_session: 'Delete',
  reset_session: 'Reset',
}

/** What the coach is doing while a tool runs (stream progress, "looked at" line). */
export const COACH_TOOL_LABELS: Record<string, string> = {
  get_activities: 'Listing activities',
  get_activity_detail: 'Analysing the session',
  get_swim_sets: 'Reading swim sets',
  get_wellness_trend: 'Checking recovery',
  get_fitness: 'Checking fitness and load',
  get_week_plan: 'Reading the week',
  get_thresholds: 'Checking thresholds',
  get_activity_segments: 'Measuring reps and segments',
  find_similar_sessions: 'Comparing similar sessions',
  get_notes: 'Reading the notebook',
  propose_note: 'Drafting a note',
  propose_threshold_update: 'Drafting a threshold change',
  propose_week: 'Checking the week against plan rules',
  propose_plan_changes: 'Checking plan changes',
  check_workout: 'Checking a workout',
  get_planned_workout: 'Reading a planned workout',
  draft_week: 'Drafting the week',
  draft_session_edit: 'Drafting a session change',
}

/** Max plan actions in one propose_plan_changes call: bigger batches tripped both the policy engine and user trust. */
export const MAX_ACTIONS_PER_TURN = 8

/* ────────────────────────────── Policy result ─────────────────────────── */

export type PolicyRiskLevel = 'low' | 'medium' | 'high'
export type PolicyStatus = 'approved' | 'rejected'

export type CoachActionPolicy = {
  status: PolicyStatus
  riskLevel: PolicyRiskLevel
  violations: string[]
  warnings: string[]
  evidence: string[]
}

/* ────────────────────────────── API DTOs ──────────────────────────────── */

export type CoachThreadSummary = {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  messageCount: number
  pendingActionCount: number
  appliedActionCount: number
  lastMessagePreview: string | null
}

export type CoachMessageDto = {
  id: string
  role: 'user' | 'assistant' | 'system' | 'tool'
  content: string
  createdAt: string
  meta: Record<string, unknown> | null
  /** Actions proposed by this assistant turn (if any), in display order. */
  actions: CoachActionDto[]
}

export type CoachActionStatus = 'pending' | 'applied' | 'reverted' | 'rejected' | 'failed'

/**
 * Cards on a coach message: plan edits (`CoachAction`, applied to plan_sessions
 * through the policy engine) and the tool coach's other proposals: a notebook
 * note, a threshold change, an agreed week (saved as a notebook note). All are
 * stored in coach_actions and applied only when the athlete presses Apply.
 */
export const PROPOSAL_ACTION_TYPES = ['note', 'threshold', 'week'] as const
export type ProposalActionType = (typeof PROPOSAL_ACTION_TYPES)[number]
export type CoachCardType = CoachActionType | ProposalActionType

export function isProposalType(t: string): t is ProposalActionType {
  return (PROPOSAL_ACTION_TYPES as readonly string[]).includes(t)
}

export type WeekProposalSession = {
  date: string
  type: PlanSessionType
  title: string
  durationMin: number
  intensity: 'rest' | 'easy' | 'moderate' | 'hard'
  description?: string
  workoutText?: string
}

/** Mirrors `proposalSchema` in server/services/coachTools/tools/proposals.ts. */
export type ProposalPayload =
  | {
      type: 'note'
      kind: string
      title: string
      body: string
      effectiveDate: string | null
      expiresAt: string | null
      replacesNoteId: number | null
    }
  | { type: 'threshold'; metric: 'ftp' | 'css' | 'run_threshold_pace' | 'lthr'; value: number; evidence: string }
  | { type: 'week'; weekOf: string; sessions: WeekProposalSession[]; rationale: string }

export type ProposalPreview = {
  summary: string
  /** Threshold: current and proposed value, formatted. */
  current?: string | null
  proposed?: string | null
  changePct?: number | null
  /** Note: the older note this one archives. */
  replaces?: { id: number; title: string } | null
  /** Week: one line per day plus totals. */
  byDay?: string[]
  minutes?: number
  estLoad?: number
  hardDays?: number
}

type CardBase = {
  id: number
  threadId: string
  messageId: string | null
  status: CoachActionStatus
  riskLevel: PolicyRiskLevel | null
  policy: CoachActionPolicy | null
  appliedAt: string | null
  revertedAt: string | null
  createdAt: string
}

export type PlanActionDto = CardBase & {
  actionType: CoachActionType
  payload: CoachAction
  preview: ActionPreview | null
}

export type ProposalActionDto = CardBase & {
  actionType: ProposalActionType
  payload: ProposalPayload
  preview: ProposalPreview | null
}

export type CoachActionDto = PlanActionDto | ProposalActionDto

export function isProposalAction(a: CoachActionDto): a is ProposalActionDto {
  return isProposalType(a.actionType)
}

export type CoachThreadDto = {
  thread: CoachThreadSummary
  messages: CoachMessageDto[]
}

/* ────────────────────────────── Preview shape ─────────────────────────── */

/**
 * What we render in <SessionDiff>. `current` is null for `add_session` (it's
 * a brand-new row); `proposed` is null for `delete_session` and `reset_session`
 * when the reset returns to the AI baseline payload.
 */
export type PreviewSessionSnapshot = {
  sessionId: number | null
  weekNumber: number
  dayOfWeek: number
  scheduledDate: string
  sessionKey: string | null
  type: PlanSessionType
  title: string
  description: string | null
  durationMin: number | null
  target: Record<string, unknown>
  source: 'plan' | 'custom'
}

export type ActionPreview = {
  current: PreviewSessionSnapshot | null
  proposed: PreviewSessionSnapshot | null
  /** Free-text 1-line explainer the UI puts under the diff. */
  summary: string
}

/* ────────────────────────────── Request schemas ───────────────────────── */

export const createThreadInputSchema = z.object({
  title: z.string().min(1).max(120).optional(),
})
export type CreateThreadInput = z.infer<typeof createThreadInputSchema>

export const sendMessageInputSchema = z.object({
  content: z.string().min(1).max(8000),
})
export type SendMessageInput = z.infer<typeof sendMessageInputSchema>

/* ────────────────────────────── Rate limit DTO ────────────────────────── */

export type RateLimitStatus = {
  key: string
  limit: number
  used: number
  remaining: number
  windowSeconds: number
  resetAt: string
  bypassed: boolean
}

/* ────────────────────────────── Helpers ───────────────────────────────── */

export const ISO_DAY_NAMES = DAY_NAMES // re-export so coach components don't need to import plan
