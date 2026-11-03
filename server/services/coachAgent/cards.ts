import { eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { evaluateActions } from '../coach/policy'
import { buildPreview } from '../coach/apply'
import { applyProposal } from '../coachTools/apply'
import { proposalSchema, type Proposal } from '../coachTools/tools/proposals'
import type { PlanChangesProposal } from '../coachTools/tools/planChanges'
import type { CoachData } from '../coachTools/types'
import { archiveNote, updateNote } from '../notes/service'
import { recordThresholdChange } from '../load/thresholds'
import type { CoachActionPolicy, ProposalPreview, PolicyRiskLevel } from '~~/shared/schemas/coach'
import type { AgentProposal } from './agent'

/**
 * Proposal cards. The agent's propose_* tool outputs become coach_actions rows
 * on the assistant message (status `pending`), so they survive a reload and
 * share apply / dismiss / undo with the plan-edit cards:
 *   - plan_changes → one row per plan action (move_session, …), re-checked by
 *     the plan policy here; a policy rejection is stored as `rejected`/high.
 *   - note / threshold / week → one row each, applied by coachTools/apply.ts.
 */

type Row = typeof schema.coachActions.$inferInsert

function proposalPreview(p: Proposal, out: Record<string, unknown>): ProposalPreview {
  switch (p.type) {
    case 'note': {
      const replaces = (out.replaces as ProposalPreview['replaces']) ?? null
      return { summary: `Save to notebook: ${p.title}`, replaces }
    }
    case 'threshold':
      return {
        summary: `Set ${p.metric.replace(/_/g, ' ')} to ${String(out.proposed ?? p.value)}`,
        current: (out.current as string | undefined) ?? null,
        proposed: (out.proposed as string | undefined) ?? null,
        changePct: (out.changePct as number | undefined) ?? null,
      }
    case 'week': {
      const s = (out.summary ?? {}) as { byDay?: string[]; minutes?: number; estLoad?: number; hardDays?: number }
      return { summary: `Week of ${p.weekOf}`, byDay: s.byDay, minutes: s.minutes, estLoad: s.estLoad, hardDays: s.hardDays }
    }
  }
}

function proposalPolicy(p: Proposal, out: Record<string, unknown>): CoachActionPolicy {
  const issues = (out.issues as { severity: 'hard' | 'soft'; message: string }[] | undefined) ?? []
  const flags = (out.flags as string[] | undefined) ?? []
  const violations = issues.filter((i) => i.severity === 'hard').map((i) => i.message)
  const warnings = [...issues.filter((i) => i.severity === 'soft').map((i) => i.message), ...flags]
  if (typeof out.note === 'string') warnings.push(out.note)
  // Week plans are advice saved to the notebook, so rule breaks warn instead of block.
  const riskLevel: PolicyRiskLevel = violations.length || warnings.length || p.type === 'threshold' ? 'medium' : 'low'
  return { status: 'approved', riskLevel, violations, warnings, evidence: [] }
}

/** Turn one turn's proposals into coach_actions rows for `messageId`. */
export async function buildCardRows(
  proposals: AgentProposal[],
  ctx: { threadId: string; messageId: string; data: CoachData },
): Promise<Row[]> {
  const rows: Row[] = []
  const now = new Date()
  // A corrected week (the model fixing a rule warning) supersedes the earlier one.
  const lastWeekIdx = new Map<string, number>()
  proposals.forEach(({ output }, i) => {
    const p = output.proposal as { type?: string; weekOf?: string } | undefined
    if (p?.type === 'week' && p.weekOf) lastWeekIdx.set(p.weekOf, i)
  })
  for (const [i, { output }] of proposals.entries()) {
    const wk = output.proposal as { type?: string; weekOf?: string } | undefined
    if (wk?.type === 'week' && wk.weekOf && lastWeekIdx.get(wk.weekOf) !== i) continue
    const raw = output.proposal as { type?: string } | undefined
    if (!raw) continue
    if (raw.type === 'plan_changes') {
      const pc = raw as PlanChangesProposal
      const slice = await ctx.data.getPlanSlice()
      if (!slice || slice.planId !== pc.planId) continue
      const policy = evaluateActions(pc.actions, slice)
      pc.actions.forEach((action, i) => {
        const verdict = policy.actionResults[i]
        rows.push({
          threadId: ctx.threadId,
          messageId: ctx.messageId,
          planId: slice.planId,
          actionType: action.type,
          payload: action as unknown as Record<string, unknown>,
          preview: buildPreview(action, slice) as unknown as Record<string, unknown>,
          status: verdict?.status === 'rejected' ? 'rejected' : 'pending',
          riskLevel: verdict?.riskLevel ?? 'low',
          policyEvaluation: (verdict ?? null) as Record<string, unknown> | null,
          createdAt: now,
        })
      })
      continue
    }
    const parsed = proposalSchema.safeParse(raw)
    if (!parsed.success) continue
    const p = parsed.data
    const policy = proposalPolicy(p, output)
    rows.push({
      threadId: ctx.threadId,
      messageId: ctx.messageId,
      planId: null,
      actionType: p.type,
      payload: p as unknown as Record<string, unknown>,
      preview: proposalPreview(p, output) as unknown as Record<string, unknown>,
      status: 'pending',
      riskLevel: policy.riskLevel,
      policyEvaluation: policy as unknown as Record<string, unknown>,
      createdAt: now,
    })
  }
  return rows
}

export type AppliedProposal = {
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  change: Record<string, unknown>
}

/** Apply a stored note / threshold / week card. */
export async function applyProposalCard(userId: string, payload: unknown, today: string): Promise<AppliedProposal> {
  const parsed = proposalSchema.safeParse(payload)
  if (!parsed.success) throw new Error('Stored proposal is invalid.')
  const p = parsed.data
  let before: Record<string, unknown> | null = null
  if (p.type === 'threshold') {
    const row = await useDb().query.athleteMetrics.findFirst({ where: eq(schema.athleteMetrics.userId, userId) })
    before = { metrics: row?.payload ?? null }
  }
  const result = await applyProposal(userId, p, today)
  return {
    before,
    after: result.note ? { noteId: result.note.id } : result.threshold ? { threshold: result.threshold } : null,
    change: result as unknown as Record<string, unknown>,
  }
}

/** Undo an applied note / threshold / week card. */
export async function revertProposalCard(
  userId: string,
  actionType: string,
  appliedChange: Record<string, unknown> | null,
  before: Record<string, unknown> | null,
  today: string,
): Promise<void> {
  if (actionType === 'note' || actionType === 'week') {
    const note = appliedChange?.note as { id?: number } | undefined
    if (note?.id) await archiveNote(userId, note.id, today)
    const restored = appliedChange?.archivedNoteId
    if (typeof restored === 'number') await updateNote(userId, restored, { status: 'active' }, today)
    return
  }
  if (actionType === 'threshold') {
    const metrics = before?.metrics as Record<string, unknown> | null | undefined
    if (!metrics) throw new Error('No earlier thresholds to restore; change them in Settings → Metrics.')
    await useDb()
      .update(schema.athleteMetrics)
      .set({ payload: metrics, updatedAt: new Date() })
      .where(eq(schema.athleteMetrics.userId, userId))
    await recordThresholdChange(userId, today, {
      ftpWatts: (metrics.ftpWatts as number | undefined) ?? null,
      runThresholdSecPerKm: (metrics.thresholdPacePerKmSeconds as number | undefined) ?? null,
      swimCssSecPer100m: (metrics.cssSecondsPer100m as number | undefined) ?? null,
      maxHr: (metrics.maxHr as number | undefined) ?? null,
    })
    return
  }
  throw new Error(`Cannot revert a ${actionType} card.`)
}

/** One line per card for the model's view of earlier turns. */
export function cardHistoryLine(row: { actionType: string; status: string; preview: unknown }): string {
  const summary = (row.preview as { summary?: string } | null)?.summary ?? row.actionType
  const state = row.status === 'applied' ? 'accepted' : row.status === 'rejected' ? 'dismissed or blocked' : row.status
  return `[proposal ${row.actionType}: ${summary} → ${state}]`
}
