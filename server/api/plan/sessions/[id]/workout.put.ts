import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam } from '../../../../utils/plan'
import { useDb, schema } from '../../../../db/client'
import { loadEffectiveSession, workoutSportFor } from '../../../../services/sync/workoutPush'
import { textToTarget, WorkoutTextError } from '../../../../services/workouts/session'
import { sessionWorkoutInputSchema } from '~~/shared/schemas/workouts'

/**
 * Save builder text onto a plan session. The text becomes the session's
 * target, with derived blocks, and durationMin follows the text. Custom
 * sessions update in place. AI sessions merge it into their override, so
 * earlier title or schedule edits survive. The old AI target chips (zone,
 * pace, intervals…) are dropped because they described the previous workout.
 * Notes are kept.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid session id' })
  const parsed = sessionWorkoutInputSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid workout', data: parsed.error.flatten() })
  }

  const session = await loadEffectiveSession(user.id, id)
  if (!session) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  const sport = workoutSportFor(session.type)
  if (!sport) {
    throw createError({ statusCode: 400, statusMessage: 'The workout builder supports run and bike sessions.' })
  }

  let converted
  try {
    converted = await textToTarget(user.id, parsed.data.text, sport, { notes: session.target?.notes })
  } catch (err) {
    if (err instanceof WorkoutTextError) throw createError({ statusCode: 400, statusMessage: err.message })
    throw err
  }

  const db = useDb()
  const title = parsed.data.title ?? session.title
  if (session.source === 'custom') {
    await db
      .update(schema.planSessions)
      .set({ title, durationMin: converted.durationMin, target: converted.target as Record<string, unknown> })
      .where(eq(schema.planSessions.id, session.id))
    return { durationMin: converted.durationMin }
  }

  const where = and(
    eq(schema.customWorkouts.planId, session.planId),
    eq(schema.customWorkouts.sessionKey, session.sessionKey),
    eq(schema.customWorkouts.weekNumber, session.weekNumber),
  )
  const existing = await db.query.customWorkouts.findFirst({ where })
  const payload = {
    ...((existing?.payload ?? {}) as Record<string, unknown>),
    title,
    durationMin: converted.durationMin,
    target: converted.target,
  }
  await db
    .insert(schema.customWorkouts)
    .values({
      planId: session.planId,
      sessionKey: session.sessionKey,
      weekNumber: session.weekNumber,
      payload,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schema.customWorkouts.planId, schema.customWorkouts.sessionKey, schema.customWorkouts.weekNumber],
      set: { payload, updatedAt: new Date() },
    })
  return { durationMin: converted.durationMin }
})
