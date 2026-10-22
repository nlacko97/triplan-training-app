import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam } from '../../../utils/plan'
import { findLibraryWorkout, libraryEvent } from '../../../services/workouts/library'
import { requireCreds, sendAndRecord, WorkoutPushError } from '../../../services/sync/workoutPush'
import { IntervalsIcuApiError } from '../../../services/sync/intervalsIcu'
import { parseWorkout } from '~~/shared/workout/parse'
import { scheduleWorkoutInputSchema } from '~~/shared/schemas/workouts'

/**
 * Push a library workout straight to the intervals.icu calendar on a date,
 * without putting it in the plan (e.g. when no plan covers that date). Same
 * relay to Garmin. Re-pushing the same workout+date updates the event.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid workout id' })
  const parsed = scheduleWorkoutInputSchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid date' })

  const row = await findLibraryWorkout(user.id, id)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Workout not found' })
  if (!parseWorkout(row.text, { sport: row.sport }).doc.steps.length) {
    throw createError({ statusCode: 400, statusMessage: 'The workout has no steps intervals.icu would recognise.' })
  }

  try {
    const creds = await requireCreds(user.id)
    const res = await sendAndRecord(user.id, creds, libraryEvent(row, parsed.data.date), row.sport)
    return { ok: true, ...res }
  } catch (err) {
    if (err instanceof WorkoutPushError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    if (err instanceof IntervalsIcuApiError) {
      throw createError({ statusCode: err.status === 401 ? 401 : 400, statusMessage: err.message })
    }
    throw err
  }
})
