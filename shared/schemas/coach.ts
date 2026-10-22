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

/* ────────────────────────────── Assistant reply ───────────────────────── */

/**
 * Cap actions per turn at 8 — keeps the model from rewriting the plan and
 * matches policy engine's load-cap thresholds. v2 used 8 as well; bigger
 * batches reliably tripped both the policy engine and user trust.
 */
export const MAX_ACTIONS_PER_TURN = 8

export const coachAssistantReplySchema = z.object({
  assistantMessage: z.string().min(1).max(2500),
  detectedIntent: z.enum(['question', 'plan_change', 'question_and_plan_change']),
  actions: z.array(coachActionSchema).max(MAX_ACTIONS_PER_TURN).default([]),
  safetyNotes: z.array(z.string().min(1).max(220)).max(5).default([]),
  followUpQuestions: z.array(z.string().min(1).max(220)).max(4).default([]),
})

export type CoachAssistantReply = z.infer<typeof coachAssistantReplySchema>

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

export type CoachActionDto = {
  id: number
  threadId: string
  messageId: string | null
  actionType: CoachActionType
  status: CoachActionStatus
  riskLevel: PolicyRiskLevel | null
  payload: CoachAction
  preview: ActionPreview | null
  policy: CoachActionPolicy | null
  appliedAt: string | null
  revertedAt: string | null
  createdAt: string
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
  content: z.string().min(1).max(2000),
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
