import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { useDb, schema } from '../../../../db/client'

/**
 * Delete a thread (cascades to messages + actions).
 *
 * Applied actions stay applied — deleting the thread doesn't roll back plan
 * changes. The user can revert from a future thread or from the plan UI.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const threadId = getRouterParam(event, 'id')
  if (!threadId) throw createError({ statusCode: 400, statusMessage: 'Missing thread id' })

  const db = useDb()
  const result = await db
    .delete(schema.coachThreads)
    .where(
      and(eq(schema.coachThreads.id, threadId), eq(schema.coachThreads.userId, user.id)),
    )
    .returning({ id: schema.coachThreads.id })

  if (result.length === 0) throw createError({ statusCode: 404, statusMessage: 'Thread not found' })

  return { deleted: true }
})
