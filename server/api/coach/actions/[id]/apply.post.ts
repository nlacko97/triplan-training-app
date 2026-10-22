import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { useDb, schema } from '../../../../db/client'
import { applyAction } from '../../../../services/coach/apply'
import { hydrateAction } from '../../../../services/coach/hydrate'
import { applyProposalCard } from '../../../../services/coachAgent/cards'
import { userToday } from '../../../../services/technique/load'
import { isProposalType, type CoachAction, type CoachActionDto } from '~~/shared/schemas/coach'

/**
 * Apply a previewed coach action. Strictly user-initiated — the coach API
 * never auto-applies, even when policy reports SAFE.
 *
 * Returns the updated action DTO with status='applied' and the after-snapshot
 * for the UI to render the applied-state row.
 */
export default defineEventHandler(async (event): Promise<{ action: CoachActionDto }> => {
  const user = requireAuth(event)
  const actionIdRaw = getRouterParam(event, 'id')
  const actionId = Number(actionIdRaw)
  if (!Number.isInteger(actionId) || actionId <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid action id' })
  }

  const db = useDb()

  // Authorize via thread → user. coach_actions has no userId column directly.
  const row = await db
    .select({ action: schema.coachActions, thread: schema.coachThreads })
    .from(schema.coachActions)
    .innerJoin(
      schema.coachThreads,
      eq(schema.coachActions.threadId, schema.coachThreads.id),
    )
    .where(and(eq(schema.coachActions.id, actionId), eq(schema.coachThreads.userId, user.id)))
    .limit(1)
  const hit = row[0]
  if (!hit) throw createError({ statusCode: 404, statusMessage: 'Action not found' })
  if (hit.action.status !== 'pending') {
    throw createError({
      statusCode: 409,
      statusMessage: `Action is already ${hit.action.status}; cannot apply again.`,
    })
  }
  if (hit.action.riskLevel === 'high') {
    throw createError({
      statusCode: 400,
      statusMessage: 'This action was rejected by the policy engine and cannot be applied.',
    })
  }
  // Notebook / threshold / week proposals from the tool coach.
  if (isProposalType(hit.action.actionType)) {
    try {
      const result = await applyProposalCard(user.id, hit.action.payload, await userToday(user.id))
      const [updated] = await db
        .update(schema.coachActions)
        .set({
          status: 'applied',
          appliedAt: new Date(),
          beforeSnapshot: result.before,
          afterSnapshot: result.after,
          appliedChange: result.change,
        })
        .where(eq(schema.coachActions.id, actionId))
        .returning()
      return { action: hydrateAction(updated!) }
    } catch (err) {
      const message = (err as { statusMessage?: string }).statusMessage ?? (err instanceof Error ? err.message : 'Apply failed.')
      throw createError({ statusCode: 400, statusMessage: message })
    }
  }

  if (!hit.action.planId) {
    throw createError({ statusCode: 400, statusMessage: 'Action has no plan target.' })
  }

  const payload = hit.action.payload as unknown as CoachAction

  try {
    const result = await applyAction(user.id, hit.action.planId, payload)
    const [updated] = await db
      .update(schema.coachActions)
      .set({
        status: 'applied',
        appliedAt: new Date(),
        beforeSnapshot: result.before as Record<string, unknown> | null,
        afterSnapshot: result.after as Record<string, unknown> | null,
        appliedChange: result as unknown as Record<string, unknown>,
      })
      .where(eq(schema.coachActions.id, actionId))
      .returning()
    if (!updated) throw createError({ statusCode: 500, statusMessage: 'Failed to record apply.' })
    return { action: hydrateAction(updated) }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Apply failed.'
    await db
      .update(schema.coachActions)
      .set({ status: 'failed', appliedChange: { error: message } })
      .where(eq(schema.coachActions.id, actionId))
    throw createError({ statusCode: 500, statusMessage: message })
  }
})
