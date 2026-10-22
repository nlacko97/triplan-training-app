import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { useDb, schema } from '../../../../db/client'
import { resolveActivePlanId } from '../../../../utils/plan'

/**
 * Mark a reconciliation task resolved (user provided the input it asked for).
 * Doesn't change the underlying match — accept/reject endpoints handle that.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing task id' })

  // Only tasks of the active plan are actionable; archived plans' tasks are
  // frozen history.
  const planId = await resolveActivePlanId(user.id)
  if (!planId) throw createError({ statusCode: 404, statusMessage: 'No active plan' })

  const db = useDb()
  const updated = await db
    .update(schema.reconciliationTasks)
    .set({ status: 'resolved', resolvedAt: new Date() })
    .where(
      and(
        eq(schema.reconciliationTasks.userId, user.id),
        eq(schema.reconciliationTasks.planId, planId),
        eq(schema.reconciliationTasks.id, id),
      ),
    )
    .returning({ id: schema.reconciliationTasks.id })
  if (updated.length === 0) throw createError({ statusCode: 404, statusMessage: 'Task not found' })

  return { ok: true }
})
