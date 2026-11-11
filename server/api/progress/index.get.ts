import { requireAuth } from '../../utils/require-auth'
import { loadProgress } from '../../services/progress/load'
import type { ProgressResponse } from '~~/shared/progress'

/**
 * Progress page: threshold history, efficiency clouds, monthly markers per
 * sport, engine series, annotations and the weekly intensity mix. Owner-only:
 * always the signed-in athlete's own data.
 */
export default defineEventHandler(async (event): Promise<ProgressResponse> => {
  const user = requireAuth(event)
  return loadProgress(user.id)
})
