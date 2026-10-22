import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam } from '../../../utils/plan'
import { useDb, schema } from '../../../db/client'
import { toApiLibraryWorkout } from '../../../services/workouts/library'
import { libraryWorkoutInputSchema, type ApiLibraryWorkout } from '~~/shared/schemas/workouts'

/**
 * Update a library workout. Sessions already scheduled from it keep their own
 * copy of the text (scheduling snapshots it), so this never changes the plan.
 */
export default defineEventHandler(async (event): Promise<{ workout: ApiLibraryWorkout }> => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid workout id' })
  const parsed = libraryWorkoutInputSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid workout', data: parsed.error.flatten() })
  }
  const [row] = await useDb()
    .update(schema.workoutLibrary)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(eq(schema.workoutLibrary.id, id), eq(schema.workoutLibrary.userId, user.id)))
    .returning()
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Workout not found' })
  return { workout: toApiLibraryWorkout(row) }
})
