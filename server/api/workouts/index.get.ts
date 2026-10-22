import { desc, eq } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { toApiLibraryWorkout } from '../../services/workouts/library'
import type { ApiLibraryWorkout } from '~~/shared/schemas/workouts'

/** The athlete's saved builder workouts, most recently edited first. */
export default defineEventHandler(async (event): Promise<{ workouts: ApiLibraryWorkout[] }> => {
  const user = requireAuth(event)
  const rows = await useDb()
    .select()
    .from(schema.workoutLibrary)
    .where(eq(schema.workoutLibrary.userId, user.id))
    .orderBy(desc(schema.workoutLibrary.updatedAt))
  return { workouts: rows.map(toApiLibraryWorkout) }
})
