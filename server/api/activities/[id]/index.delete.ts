import { and, eq, isNull } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'

/**
 * Soft-deletes a synced activity. A hard delete would be undone by the next
 * sync (the activity still exists upstream), so we set a tombstone that the
 * sync upsert preserves and every reader filters out (see utils/workouts.ts).
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const externalId = getRouterParam(event, 'id')
  if (!externalId) {
    throw createError({ statusCode: 400, statusMessage: 'Missing activity id' })
  }
  const db = useDb()
  const deleted = await db
    .update(schema.intervalsIcuWorkouts)
    .set({ deletedAt: new Date(), deletedReason: 'user' })
    .where(
      and(
        eq(schema.intervalsIcuWorkouts.userId, user.id),
        eq(schema.intervalsIcuWorkouts.externalId, externalId),
        isNull(schema.intervalsIcuWorkouts.deletedAt),
      ),
    )
    .returning({ id: schema.intervalsIcuWorkouts.id })

  if (!deleted.length) {
    throw createError({ statusCode: 404, statusMessage: 'Activity not found' })
  }
  return { success: true }
})
