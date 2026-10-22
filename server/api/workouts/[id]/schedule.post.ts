import { eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { nextCustomSessionKey, parseIdParam, resolveActivePlanId } from '../../../utils/plan'
import { useDb, schema } from '../../../db/client'
import { findLibraryWorkout } from '../../../services/workouts/library'
import { textToTarget, WorkoutTextError } from '../../../services/workouts/session'
import { differenceInCalendarDays, parseISO } from '../../../services/plan/date'
import { scheduleWorkoutInputSchema } from '~~/shared/schemas/workouts'

/**
 * Put a library workout on a date in the active plan, as a custom session
 * holding a copy of the text. It then shows on the week board and can be
 * pushed to intervals.icu like any other session. Editing the library workout
 * later doesn't change sessions already scheduled from it.
 */
export default defineEventHandler(async (event): Promise<{ sessionId: number; weekNumber: number }> => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid workout id' })
  const parsed = scheduleWorkoutInputSchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid date' })

  const workout = await findLibraryWorkout(user.id, id)
  if (!workout) throw createError({ statusCode: 404, statusMessage: 'Workout not found' })

  const planId = await resolveActivePlanId(user.id)
  if (!planId) {
    throw createError({ statusCode: 400, statusMessage: 'You need an active plan to schedule workouts.' })
  }
  const db = useDb()
  const plan = await db.query.trainingPlans.findFirst({
    where: eq(schema.trainingPlans.id, planId),
    columns: { startDate: true, endDate: true },
  })
  if (!plan) throw createError({ statusCode: 404, statusMessage: 'Plan not found' })
  const { date } = parsed.data
  if (date < plan.startDate || date > plan.endDate) {
    throw createError({
      statusCode: 400,
      statusMessage: `Pick a date inside your plan (${plan.startDate} – ${plan.endDate}).`,
    })
  }

  // Same week/day addressing as custom sessions: relative to the plan start.
  const offset = differenceInCalendarDays(parseISO(date), parseISO(plan.startDate))
  const weekNumber = Math.floor(offset / 7) + 1
  const dayOfWeek = (offset % 7) + 1

  let converted
  try {
    converted = await textToTarget(user.id, workout.text, workout.sport)
  } catch (err) {
    if (err instanceof WorkoutTextError) throw createError({ statusCode: 400, statusMessage: err.message })
    throw err
  }

  const sessionKey = await nextCustomSessionKey(planId, weekNumber, dayOfWeek)
  const [row] = await db
    .insert(schema.planSessions)
    .values({
      planId,
      weekNumber,
      dayOfWeek,
      sessionKey,
      type: workout.sport,
      title: workout.name.length >= 2 ? workout.name : `${workout.name} workout`,
      description: null,
      durationMin: converted.durationMin,
      target: converted.target as Record<string, unknown>,
      scheduledDate: date,
      source: 'custom',
    })
    .returning({ id: schema.planSessions.id })
  if (!row) throw createError({ statusCode: 500, statusMessage: 'Failed to schedule workout' })
  return { sessionId: row.id, weekNumber }
})
