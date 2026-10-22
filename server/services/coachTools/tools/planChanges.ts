import { z } from 'zod/v4'
import { defineTool } from '../types'
import { isoDate } from '../inputs'
import { compact, weekday } from '../format'
import { coachActionSchema, MAX_ACTIONS_PER_TURN, type CoachAction } from '~~/shared/schemas/coach'
import { evaluateActions } from '../../coach/policy'
import { buildPreview } from '../../coach/apply'
import type { PlanSlice } from '../../coach/types'

/**
 * Edits to the athlete's active app plan (plan_sessions), as proposals. The
 * actions are the same ones the plan UI and the old coach used, checked by the
 * same policy engine (server/services/coach/policy.ts → shared/planRules.ts:
 * load caps, hard-day stacking, race weeks). Nothing is written here; the agent
 * stores each action as a pending coach_actions row and the athlete applies it
 * from its card (POST /api/coach/actions/:id/apply), with undo.
 */

const PLAN_TYPES = ['swim', 'bike', 'run', 'strength', 'brick', 'rest', 'test'] as const

const target = z
  .object({
    zone: z.string().max(120).optional(),
    rpe: z.number().min(0).max(10).optional(),
    pacePerKm: z.string().max(160).optional(),
    power: z.string().max(160).optional(),
    heartRate: z.string().max(160).optional(),
    distanceKm: z.number().min(0).max(400).optional(),
    notes: z.string().max(800).optional(),
    workoutText: z.string().max(3000).optional().describe('intervals.icu workout text; becomes the pushed workout'),
  })
  .describe('Session targets. Only the fields you set are written.')

const reason = z.string().min(2).max(280).describe('One line the athlete reads on the card.')

const actionInput = z.discriminatedUnion('type', [
  z.object({ type: z.literal('move_session'), session_id: z.number().int().positive(), new_date: isoDate, reason }),
  z.object({
    type: z.literal('update_session'),
    session_id: z.number().int().positive(),
    changes: z.object({
      type: z.enum(PLAN_TYPES).optional(),
      title: z.string().min(2).max(120).optional(),
      description: z.string().max(800).nullable().optional(),
      duration_min: z.number().int().min(0).max(600).nullable().optional(),
      target: target.optional(),
    }),
    reason,
  }),
  z.object({
    type: z.literal('add_session'),
    date: isoDate,
    session_type: z.enum(PLAN_TYPES),
    title: z.string().min(2).max(120),
    description: z.string().max(800).optional(),
    duration_min: z.number().int().min(0).max(600).optional(),
    target: target.optional(),
    reason,
  }),
  z.object({ type: z.literal('delete_session'), session_id: z.number().int().positive(), reason }),
  z.object({
    type: z.literal('reset_session'),
    session_id: z.number().int().positive(),
    reason: reason.describe('Undo earlier edits and restore the generated version.'),
  }),
])

type ActionInput = z.infer<typeof actionInput>

/** Tool input (snake_case, dates) → the plan engine's CoachAction (week + ISO weekday for adds). */
export function toCoachAction(a: ActionInput, slice: PlanSlice): { action?: CoachAction; error?: string } {
  let candidate: unknown
  switch (a.type) {
    case 'move_session':
      candidate = { type: a.type, sessionId: a.session_id, newDate: a.new_date, reason: a.reason }
      break
    case 'update_session': {
      const c = a.changes
      const changes: Record<string, unknown> = {}
      if (c.type !== undefined) changes.type = c.type
      if (c.title !== undefined) changes.title = c.title
      if (c.description !== undefined) changes.description = c.description
      if (c.duration_min !== undefined) changes.durationMin = c.duration_min
      if (c.target !== undefined) changes.target = c.target
      candidate = { type: a.type, sessionId: a.session_id, changes, reason: a.reason }
      break
    }
    case 'add_session': {
      const days = Math.floor((Date.parse(`${a.date}T00:00:00Z`) - Date.parse(`${slice.startDate}T00:00:00Z`)) / 86_400_000)
      const weekNumber = Math.floor(days / 7) + 1
      if (days < 0 || weekNumber > slice.weeksCount) {
        return { error: `${a.date} is outside the plan (${slice.startDate}..${slice.endDate}).` }
      }
      const js = new Date(`${a.date}T00:00:00Z`).getUTCDay()
      candidate = {
        type: a.type,
        weekNumber,
        dayOfWeek: js === 0 ? 7 : js,
        sessionType: a.session_type,
        title: a.title,
        description: a.description ?? null,
        durationMin: a.duration_min ?? null,
        target: a.target,
        reason: a.reason,
      }
      break
    }
    default:
      candidate = { type: a.type, sessionId: a.session_id, reason: a.reason }
  }
  const parsed = coachActionSchema.safeParse(candidate)
  if (!parsed.success) return { error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }
  return { action: parsed.data }
}

export type PlanChangesProposal = { type: 'plan_changes'; planId: number; actions: CoachAction[] }

export const proposePlanChanges = defineTool({
  name: 'propose_plan_changes',
  kind: 'propose',
  description:
    "Propose edits to the athlete's active app plan: move, update, add, delete or reset sessions (session ids come from " +
    `get_week_plan). Up to ${MAX_ACTIONS_PER_TURN} actions, checked together by the plan policy (weekly load caps, hard sessions on ` +
    'the same or consecutive days, long-session growth, race weeks). Each action comes back approved or rejected with the ' +
    'violations; a rejected action cannot be applied, so fix it and propose again. Nothing changes until the athlete applies ' +
    'the card. Only for weeks inside the active plan; for weeks outside it use propose_week.',
  input: z.object({
    actions: z.array(actionInput).min(1).max(MAX_ACTIONS_PER_TURN),
  }),
  async handler(input, { data }) {
    const slice = await data.getPlanSlice()
    if (!slice) return { error: 'No active app plan. Use propose_week to agree a week in the notebook instead.' }
    const actions: CoachAction[] = []
    const invalid: string[] = []
    input.actions.forEach((a, i) => {
      const r = toCoachAction(a, slice)
      if (r.action) actions.push(r.action)
      else invalid.push(`action ${i + 1}: ${r.error}`)
    })
    if (invalid.length) return { error: `Invalid actions, nothing proposed. ${invalid.join(' | ')}` }

    const policy = evaluateActions(actions, slice)
    const proposal: PlanChangesProposal = { type: 'plan_changes', planId: slice.planId, actions }
    return compact({
      proposal,
      results: actions.map((a, i) => {
        const v = policy.actionResults[i]!
        const preview = buildPreview(a, slice)
        const date = preview.proposed?.scheduledDate ?? preview.current?.scheduledDate
        return {
          action: `${a.type}${'sessionId' in a ? ` #${a.sessionId}` : ''}`,
          summary: date ? `${weekday(date)} ${date}: ${preview.summary}` : preview.summary,
          status: v.status,
          risk: v.riskLevel,
          violations: v.violations,
          warnings: v.warnings,
        }
      }),
      status: 'pending_confirmation',
      instructions:
        'Nothing was changed. The athlete sees one card per action and applies the approved ones; rejected ones cannot be ' +
        'applied. Mention any rejection and what you would do instead.',
    })
  },
})
