import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam } from '../../../utils/plan'
import { findLibraryWorkout, toApiLibraryWorkout } from '../../../services/workouts/library'
import type { ApiLibraryWorkout } from '~~/shared/schemas/workouts'

export default defineEventHandler(async (event): Promise<{ workout: ApiLibraryWorkout }> => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid workout id' })
  const row = await findLibraryWorkout(user.id, id)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Workout not found' })
  return { workout: toApiLibraryWorkout(row) }
})
