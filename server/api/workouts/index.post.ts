import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { toApiLibraryWorkout } from '../../services/workouts/library'
import { libraryWorkoutInputSchema, type ApiLibraryWorkout } from '~~/shared/schemas/workouts'

/** Save a new builder workout to the library. */
export default defineEventHandler(async (event): Promise<{ workout: ApiLibraryWorkout }> => {
  const user = requireAuth(event)
  const parsed = libraryWorkoutInputSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid workout', data: parsed.error.flatten() })
  }
  const [row] = await useDb()
    .insert(schema.workoutLibrary)
    .values({ userId: user.id, ...parsed.data })
    .returning()
  if (!row) throw createError({ statusCode: 500, statusMessage: 'Failed to save workout' })
  return { workout: toApiLibraryWorkout(row) }
})
