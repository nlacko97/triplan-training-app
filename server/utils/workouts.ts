import { and, eq, isNull, type SQL } from 'drizzle-orm'
import { schema } from '../db/client'

/**
 * `intervals_icu_workouts` rows carry a tombstone (`deleted_at`) instead of
 * being hard-deleted, so a sync can't resurrect an activity the user removed.
 * Every reader must exclude tombstoned rows — use these instead of
 * hand-rolling the filter:
 *
 *   db.query.intervalsIcuWorkouts.findMany({
 *     where: and(userLiveWorkouts(userId), gte(...workoutDate, from)),
 *   })
 */

/** Condition: row is not tombstoned. */
export function liveWorkouts(): SQL {
  return isNull(schema.intervalsIcuWorkouts.deletedAt)
}

/** Condition: row belongs to `userId` and is not tombstoned. */
export function userLiveWorkouts(userId: string): SQL {
  return and(eq(schema.intervalsIcuWorkouts.userId, userId), liveWorkouts())!
}
