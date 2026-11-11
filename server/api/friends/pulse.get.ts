import { requireAuth } from '../../utils/require-auth'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { squadPulse } from '../../services/friends/feed'
import type { ApiPulse } from '~~/shared/friends'

/** The Squad pulse: everyone's week so far (Monday → the viewer's local today). PRIVACY lives in feed.ts. */
export default defineEventHandler(async (event): Promise<ApiPulse> => {
  const user = requireAuth(event)
  return squadPulse(user.id, await loadAthleteToday(user.id))
})
