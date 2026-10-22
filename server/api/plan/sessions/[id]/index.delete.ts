import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam, resolveActiveSession } from '../../../../utils/plan'
import { useDb, schema } from '../../../../db/client'
import { removePushedSession } from '../../../../services/sync/workoutPush'

/**
 * Delete a session from the active plan. Only allowed for source='custom' —
 * removing AI-planned sessions would corrupt the periodisation, so users must
 * use override / skip-log to opt out of a planned workout. Any associated
 * session log is also removed, and so is its intervals.icu event if it was
 * pushed.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid session id' })

  const resolved = await resolveActiveSession(user.id, id)
  if (!resolved) throw createError({ statusCode: 404, statusMessage: 'Session not found' })

  if (resolved.session.source !== 'custom') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Only custom sessions can be deleted — use override or skip instead.',
    })
  }

  const db = useDb()
  await db.delete(schema.sessionLogs).where(
    and(
      eq(schema.sessionLogs.userId, user.id),
      eq(schema.sessionLogs.sessionKey, resolved.session.sessionKey),
      eq(schema.sessionLogs.weekNumber, resolved.session.weekNumber),
    ),
  )
  await db.delete(schema.planSessions).where(eq(schema.planSessions.id, resolved.session.id))
  const warning = await removePushedSession(
    user.id,
    resolved.planId,
    resolved.session.weekNumber,
    resolved.session.sessionKey,
  )
  return { deleted: 1, warning }
})
