import { requireAuth } from '../../utils/require-auth'
import { checkRateLimit, RATE_LIMITS } from '../../utils/rate-limit'
import type { RateLimitStatus } from '~~/shared/schemas/coach'

/**
 * Returns the user's current coach-message rate-limit window without
 * consuming. Used by the chat header chip on page load.
 */
export default defineEventHandler(async (event): Promise<{ rateLimit: RateLimitStatus }> => {
  const user = requireAuth(event)
  const status = await checkRateLimit(user.id, RATE_LIMITS.coachMessageDaily)
  return { rateLimit: status }
})
