import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam } from '../../../utils/plan'
import { useDb, schema } from '../../../db/client'

/** Delete a library workout. Sessions scheduled from it are unaffected. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid workout id' })
  const rows = await useDb()
    .delete(schema.workoutLibrary)
    .where(and(eq(schema.workoutLibrary.id, id), eq(schema.workoutLibrary.userId, user.id)))
    .returning({ id: schema.workoutLibrary.id })
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: 'Workout not found' })
  return { deleted: 1 }
})
