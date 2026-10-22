import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam } from '../../../../utils/plan'
import { findLibraryWorkout, libraryExternalId } from '../../../../services/workouts/library'
import { removePushedEvent } from '../../../../services/sync/workoutPush'

/** Take a directly-pushed library workout off the intervals.icu calendar. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  const date = getRouterParam(event, 'date') ?? ''
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const row = await findLibraryWorkout(user.id, id)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Workout not found' })
  const warning = await removePushedEvent(user.id, libraryExternalId(id, date))
  if (warning) throw createError({ statusCode: 502, statusMessage: warning })
  return { removed: true }
})
