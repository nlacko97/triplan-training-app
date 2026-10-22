import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam, resolveActiveSession } from '../../../../utils/plan'
import { useDb, schema } from '../../../../db/client'
import { customSessionPayloadSchema } from '~~/shared/schemas/sessionLog'
import { removePushedSession } from '../../../../services/sync/workoutPush'

/**
 * Upsert a custom override for a planned session. Stored in custom_workouts
 * keyed by (planId, sessionKey, weekNumber) — payload is a partial Session
 * (any of type/title/description/durationMin/target). The active-plan endpoint
 * merges this over the AI payload before returning.
 *
 * For sessions where `source = 'custom'` we update the plan_sessions row in
 * place — there's no AI payload to layer onto.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid session id' })

  const body = await readBody(event)

  // Soft-delete: `{ deleted: true }` hides an AI-planned session (same flag the
  // coach's `delete_session` writes). Merged into any existing override so
  // earlier edits survive a later revert.
  if (body && typeof body === 'object' && (body as Record<string, unknown>).deleted === true) {
    const resolved = await resolveActiveSession(user.id, id)
    if (!resolved) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
    if (resolved.session.source === 'custom') {
      throw createError({
        statusCode: 400,
        statusMessage: 'Custom sessions are deleted via DELETE /api/plan/sessions/:id',
      })
    }
    const db = useDb()
    const existing = await db.query.customWorkouts.findFirst({
      where: and(
        eq(schema.customWorkouts.planId, resolved.planId),
        eq(schema.customWorkouts.sessionKey, resolved.session.sessionKey),
        eq(schema.customWorkouts.weekNumber, resolved.session.weekNumber),
      ),
    })
    const payload = { ...((existing?.payload ?? {}) as Record<string, unknown>), deleted: true }
    await db
      .insert(schema.customWorkouts)
      .values({
        planId: resolved.planId,
        sessionKey: resolved.session.sessionKey,
        weekNumber: resolved.session.weekNumber,
        payload,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          schema.customWorkouts.planId,
          schema.customWorkouts.sessionKey,
          schema.customWorkouts.weekNumber,
        ],
        set: { payload, updatedAt: new Date() },
      })
    const warning = await removePushedSession(
      user.id,
      resolved.planId,
      resolved.session.weekNumber,
      resolved.session.sessionKey,
    )
    return { applied: 'deleted' as const, warning }
  }

  const parsed = customSessionPayloadSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid override payload',
      data: parsed.error.flatten(),
    })
  }
  if (Object.keys(parsed.data).length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Override payload is empty' })
  }

  const resolved = await resolveActiveSession(user.id, id)
  if (!resolved) throw createError({ statusCode: 404, statusMessage: 'Session not found' })

  const db = useDb()
  const { session, planId } = resolved

  if (session.source === 'custom') {
    await db
      .update(schema.planSessions)
      .set({
        type: parsed.data.type ?? session.type,
        title: parsed.data.title ?? session.title,
        description: 'description' in parsed.data ? parsed.data.description ?? null : session.description,
        durationMin: 'durationMin' in parsed.data ? parsed.data.durationMin ?? null : session.durationMin,
        target: (parsed.data.target ?? session.target) as Record<string, unknown>,
      })
      .where(eq(schema.planSessions.id, session.id))
    return { applied: 'in-place' as const }
  }

  await db
    .insert(schema.customWorkouts)
    .values({
      planId,
      sessionKey: session.sessionKey,
      weekNumber: session.weekNumber,
      payload: parsed.data as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [
        schema.customWorkouts.planId,
        schema.customWorkouts.sessionKey,
        schema.customWorkouts.weekNumber,
      ],
      set: {
        payload: parsed.data as Record<string, unknown>,
        updatedAt: new Date(),
      },
    })
  return { applied: 'override' as const }
})
