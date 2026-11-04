import { requireAuth } from '../../utils/require-auth'
import { listFriends } from '../../services/friends/friendships'
import { countSessionInvites } from '../../services/friends/sharedSessions'
import type { ApiFriendsSummary } from '~~/shared/friends'

/** Counts for the Home inbox: friend requests and shared-session invites waiting on me. */
export default defineEventHandler(async (event): Promise<ApiFriendsSummary> => {
  const user = requireAuth(event)
  const [list, pendingInvites] = await Promise.all([listFriends(user.id), countSessionInvites(user.id)])
  return { incomingRequests: list.incoming.length, pendingInvites }
})
