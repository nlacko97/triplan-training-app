import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam, resolveActiveSession } from '../../../../utils/plan'
import { useDb, schema } from '../../../../db/client'

/**
 * Remove the custom override on a planned session so the AI-generated payload
 * is shown again. No-op for source='custom' sessions — those have no override
 * row, the user must DELETE /api/plan/sessions/[id] to remove them entirely.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid session id' })

  const resolved = await resolveActiveSession(user.id, id)
  if (!resolved) throw createError({ statusCode: 404, statusMessage: 'Session not found' })

  if (resolved.session.source === 'custom') {
    return { deleted: 0, reason: 'source-custom' as const }
  }

  const db = useDb()
  const rows = await db
    .delete(schema.customWorkouts)
    .where(
      and(
        eq(schema.customWorkouts.planId, resolved.planId),
        eq(schema.customWorkouts.sessionKey, resolved.session.sessionKey),
        eq(schema.customWorkouts.weekNumber, resolved.session.weekNumber),
      ),
    )
    .returning({ id: schema.customWorkouts.id })

  return { deleted: rows.length }
})
