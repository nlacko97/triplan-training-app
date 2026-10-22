import { and, eq, inArray } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { useDb, schema } from '../../../../db/client'
import { resolveActivePlanId } from '../../../../utils/plan'
import { dbTaskIdFor } from '../../../../services/reconcile/ids'
import { createTaskId } from '../../../../services/reconcile/engine'

/**
 * Manually accept a `matched_review` row — promotes it to `matched_auto` and
 * records the `accepted_review` reason code so re-running the engine keeps
 * the decision.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const sessionKey = getRouterParam(event, 'sessionKey')
  if (!sessionKey) throw createError({ statusCode: 400, statusMessage: 'Missing sessionKey' })

  // Session keys recur across plans — always act on the active plan's row.
  const planId = await resolveActivePlanId(user.id)
  if (!planId) throw createError({ statusCode: 404, statusMessage: 'No active plan' })

  const db = useDb()
  const row = await db.query.reconciliationMatches.findFirst({
    where: and(
      eq(schema.reconciliationMatches.userId, user.id),
      eq(schema.reconciliationMatches.planId, planId),
      eq(schema.reconciliationMatches.sessionKey, sessionKey),
    ),
  })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Match not found' })

  const reasons = Array.from(new Set([...(row.reasonCodes ?? []), 'accepted_review']))
  await db
    .update(schema.reconciliationMatches)
    .set({
      status: 'matched_auto',
      reasonCodes: reasons,
      matchedAt: row.matchedAt ?? new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.reconciliationMatches.userId, user.id),
        eq(schema.reconciliationMatches.planId, planId),
        eq(schema.reconciliationMatches.sessionKey, sessionKey),
      ),
    )

  // Resolve the review_match task for this session — namespaced id plus the
  // legacy un-prefixed id (rows written before ids were plan-scoped).
  const taskIds = [
    dbTaskIdFor(planId, 'review_match', sessionKey),
    createTaskId('review_match', sessionKey),
  ]
  await db
    .update(schema.reconciliationTasks)
    .set({ status: 'resolved', resolvedAt: new Date() })
    .where(
      and(
        eq(schema.reconciliationTasks.userId, user.id),
        eq(schema.reconciliationTasks.planId, planId),
        inArray(schema.reconciliationTasks.id, taskIds),
      ),
    )

  return { ok: true }
})
