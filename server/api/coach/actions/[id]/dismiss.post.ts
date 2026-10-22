import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { useDb, schema } from '../../../../db/client'
import { hydrateAction } from '../../../../services/coach/hydrate'
import type { CoachActionDto } from '~~/shared/schemas/coach'

/**
 * Dismiss a pending action — moves status to 'rejected' so it stops appearing
 * as actionable. Different from policy-rejection: this is user-initiated
 * ("don't suggest this, I'm not interested"). Kept in history.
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
    .select({ action: schema.coachActions })
    .from(schema.coachActions)
    .innerJoin(
      schema.coachThreads,
      eq(schema.coachActions.threadId, schema.coachThreads.id),
    )
    .where(and(eq(schema.coachActions.id, actionId), eq(schema.coachThreads.userId, user.id)))
    .limit(1)
  if (!row[0]) throw createError({ statusCode: 404, statusMessage: 'Action not found' })
  if (row[0].action.status !== 'pending') {
    throw createError({
      statusCode: 409,
      statusMessage: `Cannot dismiss an action with status '${row[0].action.status}'.`,
    })
  }

  const [updated] = await db
    .update(schema.coachActions)
    .set({ status: 'rejected' })
    .where(eq(schema.coachActions.id, actionId))
    .returning()
  if (!updated) throw createError({ statusCode: 500, statusMessage: 'Failed to dismiss.' })
  return { action: hydrateAction(updated) }
})
