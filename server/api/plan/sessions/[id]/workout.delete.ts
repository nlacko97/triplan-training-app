import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam, resolveActiveSession } from '../../../../utils/plan'
import { useDb, schema } from '../../../../db/client'
import type { SessionTarget } from '~~/shared/schemas/plan'

/**
 * Drop the builder text from a session. AI sessions go back to the AI's
 * target and duration; other override fields (title, type, …) stay. Custom
 * sessions keep the blocks derived from the text and just lose the text.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid session id' })
  const resolved = await resolveActiveSession(user.id, id)
  if (!resolved) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  const { session, planId } = resolved
  const db = useDb()

  if (session.source === 'custom') {
    const target = { ...((session.target ?? {}) as SessionTarget) }
    delete target.workoutText
    await db.update(schema.planSessions).set({ target }).where(eq(schema.planSessions.id, session.id))
    return { reverted: true }
  }

  const where = and(
    eq(schema.customWorkouts.planId, planId),
    eq(schema.customWorkouts.sessionKey, session.sessionKey),
    eq(schema.customWorkouts.weekNumber, session.weekNumber),
  )
  const existing = await db.query.customWorkouts.findFirst({ where })
  const payload = { ...((existing?.payload ?? {}) as Record<string, unknown>) }
  if (!(payload.target as SessionTarget | undefined)?.workoutText) return { reverted: false }
  delete payload.target
  delete payload.durationMin
  // Saving text always writes the title. Drop it again when it's just the AI's own.
  if (payload.title === session.title) delete payload.title
  if (Object.keys(payload).length === 0) {
    await db.delete(schema.customWorkouts).where(where)
  } else {
    await db.update(schema.customWorkouts).set({ payload, updatedAt: new Date() }).where(where)
  }
  return { reverted: true }
})
