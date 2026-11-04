import { requireAuth } from '../../../utils/require-auth'
import { listSharedSessions } from '../../../services/friends/sharedSessions'

/** Upcoming shared sessions (mine, accepted) and invites waiting on me. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  return listSharedSessions(user.id)
})
