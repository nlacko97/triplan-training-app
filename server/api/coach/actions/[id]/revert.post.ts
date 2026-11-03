import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { useDb, schema } from '../../../../db/client'
import { revertAction } from '../../../../services/coach/apply'
import { hydrateAction } from '../../../../services/coach/hydrate'
import { revertProposalCard } from '../../../../services/coachAgent/cards'
import { userToday } from '../../../../services/technique/load'
import { isProposalType } from '~~/shared/schemas/coach'
import type {
  CoachAction,
  CoachActionDto,
  PreviewSessionSnapshot,
} from '~~/shared/schemas/coach'

/**
 * Revert an already-applied coach action by restoring its before-snapshot.
 *
 * Notes:
 *   - For `add_session`, revert deletes the inserted row.
 *   - For `delete_session`, revert re-inserts a row (id may differ).
 *   - For `move_session`/`update_session`/`reset_session`, revert re-applies
 *     the prior state via the same write path used by apply().
 */
export default defineEventHandler(async (event): Promise<{ action: CoachActionDto }> => {
  const user = requireAuth(event)
  const actionIdRaw = getRouterParam(event, 'id')
  const actionId = Number(actionIdRaw)
  if (!Number.isInteger(actionId) || actionId <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid action id' })
  }

  const db = useDb()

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
  if (hit.action.status !== 'applied') {
    throw createError({
      statusCode: 409,
      statusMessage: `Cannot revert an action with status '${hit.action.status}'.`,
    })
  }
  if (isProposalType(hit.action.actionType)) {
    try {
      await revertProposalCard(
        user.id,
        hit.action.actionType,
        hit.action.appliedChange,
        hit.action.beforeSnapshot,
        await userToday(user.id),
      )
    } catch (err) {
      throw createError({ statusCode: 400, statusMessage: err instanceof Error ? err.message : 'Revert failed.' })
    }
    const [updated] = await db
      .update(schema.coachActions)
      .set({ status: 'reverted', revertedAt: new Date() })
      .where(eq(schema.coachActions.id, actionId))
      .returning()
    return { action: hydrateAction(updated!) }
  }

  if (!hit.action.planId) {
    throw createError({ statusCode: 400, statusMessage: 'Action has no plan target.' })
  }

  const payload = hit.action.payload as unknown as CoachAction
  const before = hit.action.beforeSnapshot as PreviewSessionSnapshot | null
  const after = hit.action.afterSnapshot as PreviewSessionSnapshot | null

  try {
    await revertAction(user.id, hit.action.planId, payload, before, after)
    const [updated] = await db
      .update(schema.coachActions)
      .set({ status: 'reverted', revertedAt: new Date() })
      .where(eq(schema.coachActions.id, actionId))
      .returning()
    if (!updated) throw createError({ statusCode: 500, statusMessage: 'Failed to record revert.' })
    return { action: hydrateAction(updated) }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Revert failed.'
    throw createError({ statusCode: 500, statusMessage: message })
  }
})
