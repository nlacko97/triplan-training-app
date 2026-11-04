import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam } from '../../../utils/plan'
import { removeFriend } from '../../../services/friends/friendships'

/** Decline a request, cancel mine, or unfriend. Deletes the friendship row. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  await removeFriend(user.id, id)
  return { ok: true }
})
