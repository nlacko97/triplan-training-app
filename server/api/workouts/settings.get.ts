import { requireAuth } from '../../utils/require-auth'
import { getWorkoutSettings } from '../../services/workouts/settings'
import type { ApiWorkoutSettings } from '~~/shared/schemas/workouts'

/**
 * The athlete's intervals.icu sport settings for the builder preview.
 * `?fresh=1` bypasses the short server cache (after changing zones on intervals).
 */
export default defineEventHandler(async (event): Promise<ApiWorkoutSettings> => {
  const user = requireAuth(event)
  return getWorkoutSettings(user.id, { fresh: getQuery(event).fresh === '1' })
})
