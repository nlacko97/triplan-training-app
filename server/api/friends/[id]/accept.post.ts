import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam } from '../../../utils/plan'
import { acceptFriend } from '../../../services/friends/friendships'

/** Accept a friend request addressed to me. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  await acceptFriend(user.id, id)
  return { ok: true }
})
