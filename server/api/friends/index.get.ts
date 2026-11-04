import { requireAuth } from '../../utils/require-auth'
import { listFriends } from '../../services/friends/friendships'
import type { ApiFriendsList } from '~~/shared/friends'

/** My friends (accepted), incoming requests and outgoing requests. */
export default defineEventHandler(async (event): Promise<ApiFriendsList> => {
  const user = requireAuth(event)
  return listFriends(user.id)
})
