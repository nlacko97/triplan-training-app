import { requireAuth } from '../../utils/require-auth'
import { apiAiConsent } from '../../services/consent/garminAi'

/** GET /api/account/ai-consent: the athlete's AI consent for Garmin data, and whether AI features can run. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  return apiAiConsent(user.id)
})
