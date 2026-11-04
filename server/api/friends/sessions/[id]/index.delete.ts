import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam } from '../../../../utils/plan'
import { cancelSharedSession } from '../../../../services/friends/sharedSessions'

/** Owner cancels: linked plan sessions are soft-deleted (never hard-deleted). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  return cancelSharedSession(user.id, id)
})
