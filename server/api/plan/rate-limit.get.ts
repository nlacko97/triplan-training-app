import { requireAuth } from '../../utils/require-auth'
import { checkRateLimit, RATE_LIMITS } from '../../utils/rate-limit'

/**
 * Returns the user's current plan-generation rate-limit windows without
 * consuming. Used by the Generate Plan form to show quota before submitting.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const [daily, weekly] = await Promise.all([
    checkRateLimit(user.id, RATE_LIMITS.planGenerationDaily),
    checkRateLimit(user.id, RATE_LIMITS.planGenerationWeekly),
  ])
  return { daily, weekly }
})
