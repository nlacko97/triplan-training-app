import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { applyAction } from '../coach/apply'
import { buildPreview } from '../coach/apply'
import { buildCoachContext } from '../coach/context'
import { evaluateActions } from '../coach/policy'
import type { CoachAction } from '~~/shared/schemas/coach'
import { isHardCategory, sessionCategory } from './classify'
import { addDays } from './engine'
import { actionsOf, buildReflow, finalizeProposal } from './reflow'
import { buildReviewInput, loadPlanWeek } from './service'
import { computeWeeklyReview } from './engine'
import type { ReflowItem, ReflowProposal } from './types'

/**
 * DB + coach glue for the mid-week reflow. Proposals are recomputed on demand
 * (never trusted from the client), validated with the coach policy, and applied
 * through the same `applyAction` path as the coach so every change is a
 * revertible `coach_actions` row.
 */

export type ReflowResult = {
  proposal: ReflowProposal | null
  /** Items the coach policy refused, with its reasons (never applied). */
  blocked: Array<{ title: string; reasons: string[] }>
  /** Already decided (applied/dismissed) — hidden from the banner. */
  decided: 'applied' | 'dismissed' | null
}

export async function getReflow(userId: string): Promise<ReflowResult> {
  const none: ReflowResult = { proposal: null, blocked: [], decided: null }
  const data = await loadPlanWeek(userId, 'current')
  if (!data || data.today < data.weekStartDate || data.today > data.weekEndDate) return none

  const input = await buildReviewInput(userId, data)
  const review = computeWeeklyReview(input)
  const weekStart = data.weekStartDate
  const weekEnd = data.weekEndDate
  const neighborHardDates = data.neighborSessions
    .filter(
      (s) =>
        (s.scheduledDate === addDays(weekStart, -1) || s.scheduledDate === addDays(weekEnd, 1)) &&
        isHardCategory(sessionCategory(s)),
    )
    .map((s) => s.scheduledDate)

  const base = buildReflow({
    planId: data.plan.id,
    weekNumber: data.weekNumber,
    weekStartDate: weekStart,
    asOf: data.today,
    targetMin: data.targetMin,
    outcomes: review.metrics.sessions,
    actualMinSoFar: review.metrics.volume.actualMin,
    neighborHardDates,
    unclaimed: review.metrics.extras.map((e) => ({ date: e.date, sport: e.sport })),
  })
  if (!base) return none

  const decision = await findDecision(userId, data.plan.id, data.weekNumber, base.signature)
  if (decision) return { ...none, decided: decision }

  /* Validate with the coach policy; drop items it refuses. */
  const ctx = await buildCoachContext(userId)
  if (!ctx) return none
  let items: ReflowItem[] = base.items
  const blocked: ReflowResult['blocked'] = []
  for (let pass = 0; pass < 3 && items.length; pass++) {
    const actions = actionsOf(items) as CoachAction[]
    const verdicts = evaluateActions(actions, ctx.slice).actionResults
    let cursor = 0
    const keep: ReflowItem[] = []
    for (const item of items) {
      const n = item.kind === 'move' && item.replaces ? 2 : 1
      const rejected = verdicts.slice(cursor, cursor + n).filter((v) => v.status === 'rejected')
      cursor += n
      if (rejected.length) {
        blocked.push({ title: item.title, reasons: rejected.flatMap((v) => v.violations) })
      } else keep.push(item)
    }
    if (keep.length === items.length) break
    items = keep
  }
  if (!items.length) return { proposal: null, blocked, decided: null }

  const proposal = finalizeProposal(base, items)
  return { proposal, blocked, decided: null }
}

async function findDecision(
  userId: string,
  planId: number,
  weekNumber: number,
  signature: string,
): Promise<'applied' | 'dismissed' | null> {
  try {
    const row = await useDb().query.planReflowDecisions.findFirst({
      where: and(
        eq(schema.planReflowDecisions.userId, userId),
        eq(schema.planReflowDecisions.planId, planId),
        eq(schema.planReflowDecisions.weekNumber, weekNumber),
        eq(schema.planReflowDecisions.signature, signature),
      ),
    })
    return row?.decision ?? null
  } catch {
    // Table not migrated yet.
    return null
  }
}

export async function recordDecision(
  userId: string,
  proposal: ReflowProposal,
  decision: 'applied' | 'dismissed',
  threadId: string | null,
  actionIds: number[],
) {
  await useDb()
    .insert(schema.planReflowDecisions)
    .values({
      userId,
      planId: proposal.planId,
      weekNumber: proposal.weekNumber,
      signature: proposal.signature,
      decision,
      threadId,
      actionIds,
    })
    .onConflictDoNothing()
}

/**
 * Apply a proposal through the coach path: one thread, one assistant message,
 * one coach_actions row per action (status applied, before/after snapshots
 * recorded) so each can be reverted from /coach.
 */
export async function applyReflow(
  userId: string,
  proposal: ReflowProposal,
): Promise<{ threadId: string; actionIds: number[] }> {
  const db = useDb()
  const threadId = randomUUID()
  const now = new Date()
  await db.insert(schema.coachThreads).values({
    id: threadId,
    userId,
    title: `Week ${proposal.weekNumber} reflow`,
  })
  const messageId = randomUUID()
  const lines = proposal.items.map((i) =>
    i.kind === 'move'
      ? `- Moved "${i.title}" from ${i.fromDate} to ${i.toDate}${i.replaces ? `, replacing "${i.replaces.title}"` : ''}.`
      : `- Dropped "${i.title}" (${i.fromDate}).`,
  )
  await db.insert(schema.coachThreadMessages).values({
    id: messageId,
    threadId,
    role: 'assistant',
    content: `Week ${proposal.weekNumber} reflow after missed key sessions:\n${lines.join('\n')}\nEach change can be reverted below.`,
    meta: { source: 'weekly_review_reflow' },
    createdAt: now,
  })

  const ctx = await buildCoachContext(userId)
  if (!ctx) throw createError({ statusCode: 400, statusMessage: 'No active plan.' })
  const actions = proposal.actions as CoachAction[]
  const verdicts = evaluateActions(actions, ctx.slice).actionResults
  const actionIds: number[] = []

  for (let i = 0; i < actions.length; i++) {
    const action = actions[i]!
    const verdict = verdicts[i]
    if (verdict?.status === 'rejected') {
      throw createError({
        statusCode: 422,
        statusMessage: 'The coach policy no longer allows this reflow.',
        data: { reasons: verdict.violations },
      })
    }
    const fresh = await buildCoachContext(userId)
    const preview = fresh ? buildPreview(action, fresh.slice) : null
    const [row] = await db
      .insert(schema.coachActions)
      .values({
        threadId,
        messageId,
        planId: proposal.planId,
        actionType: action.type,
        payload: action as unknown as Record<string, unknown>,
        preview: preview as unknown as Record<string, unknown> | null,
        status: 'pending',
        riskLevel: verdict?.riskLevel ?? 'low',
        policyEvaluation: (verdict ?? null) as Record<string, unknown> | null,
        createdAt: new Date(),
      })
      .returning()
    if (!row) throw createError({ statusCode: 500, statusMessage: 'Failed to record action.' })
    try {
      const result = await applyAction(userId, proposal.planId, action)
      await db
        .update(schema.coachActions)
        .set({
          status: 'applied',
          appliedAt: new Date(),
          beforeSnapshot: result.before as Record<string, unknown> | null,
          afterSnapshot: result.after as Record<string, unknown> | null,
          appliedChange: result as unknown as Record<string, unknown>,
        })
        .where(eq(schema.coachActions.id, row.id))
      actionIds.push(row.id)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Apply failed.'
      await db
        .update(schema.coachActions)
        .set({ status: 'failed', appliedChange: { error: message } })
        .where(eq(schema.coachActions.id, row.id))
      throw createError({ statusCode: 500, statusMessage: message })
    }
  }
  await db
    .update(schema.coachThreads)
    .set({ updatedAt: new Date() })
    .where(eq(schema.coachThreads.id, threadId))
  return { threadId, actionIds }
}
