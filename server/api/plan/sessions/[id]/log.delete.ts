import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam, resolveActiveSession } from '../../../../utils/plan'
import { useDb, schema } from '../../../../db/client'

/**
 * Clear a session log for the user's active plan. Idempotent — returns
 * { deleted: 0 } if there was nothing to remove.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid session id' })

  const resolved = await resolveActiveSession(user.id, id)
  if (!resolved) throw createError({ statusCode: 404, statusMessage: 'Session not found' })

  const db = useDb()
  const rows = await db
    .delete(schema.sessionLogs)
    .where(
      and(
        eq(schema.sessionLogs.userId, user.id),
        eq(schema.sessionLogs.sessionKey, resolved.session.sessionKey),
        eq(schema.sessionLogs.weekNumber, resolved.session.weekNumber),
      ),
    )
    .returning({ id: schema.sessionLogs.id })

  return { deleted: rows.length }
})
