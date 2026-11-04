import { requireAuth } from '../../utils/require-auth'
import { getNotificationPrefs } from '../../services/notifications/send'

/** GET /api/notifications/prefs: which emails the athlete wants. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  return getNotificationPrefs(user.id)
})
