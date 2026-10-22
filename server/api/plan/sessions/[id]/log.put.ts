import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam, resolveActiveSession } from '../../../../utils/plan'
import { useDb, schema } from '../../../../db/client'
import { sessionLogInputSchema, type ApiSessionLog } from '~~/shared/schemas/sessionLog'

/**
 * Upsert a completion / skip log for a session on the user's active plan.
 * Unique on (userId, sessionKey, weekNumber) — re-PUTing replaces the row in
 * place. We resolve sessionKey + weekNumber from the session row so the client
 * doesn't have to send (and can't fake) them.
 */
export default defineEventHandler(async (event): Promise<{ log: ApiSessionLog }> => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid session id' })

  const body = await readBody(event)
  const parsed = sessionLogInputSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid session log payload',
      data: parsed.error.flatten(),
    })
  }

  const resolved = await resolveActiveSession(user.id, id)
  if (!resolved) throw createError({ statusCode: 404, statusMessage: 'Session not found' })

  const db = useDb()
  const { session, planId } = resolved
  const values = {
    userId: user.id,
    planId,
    sessionKey: session.sessionKey,
    weekNumber: session.weekNumber,
    sessionDate: session.scheduledDate,
    sessionType: session.type,
    completed: parsed.data.status === 'completed',
    skipped: parsed.data.status === 'skipped',
    actualDurationMin: parsed.data.actualDurationMin ?? null,
    rpe: parsed.data.rpe ?? null,
    notes: parsed.data.notes ?? null,
    updatedAt: new Date(),
  }

  const [row] = await db
    .insert(schema.sessionLogs)
    .values(values)
    .onConflictDoUpdate({
      target: [schema.sessionLogs.userId, schema.sessionLogs.sessionKey, schema.sessionLogs.weekNumber],
      set: {
        planId: values.planId,
        sessionDate: values.sessionDate,
        sessionType: values.sessionType,
        completed: values.completed,
        skipped: values.skipped,
        actualDurationMin: values.actualDurationMin,
        rpe: values.rpe,
        notes: values.notes,
        updatedAt: values.updatedAt,
      },
    })
    .returning()

  if (!row) throw createError({ statusCode: 500, statusMessage: 'Failed to upsert session log' })

  return {
    log: {
      sessionKey: row.sessionKey,
      weekNumber: row.weekNumber,
      status: row.completed ? 'completed' : 'skipped',
      actualDurationMin: row.actualDurationMin,
      rpe: row.rpe,
      notes: row.notes,
      updatedAt: row.updatedAt.toISOString(),
    },
  }
})

