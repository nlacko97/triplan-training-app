import { requireAuth } from '../../utils/require-auth'
import { recentDebriefs } from '../../services/debrief/run'

/** GET /api/debriefs/recent: today's and yesterday's debriefs for Home (not dismissed). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  return { debriefs: await recentDebriefs(user.id) }
})
