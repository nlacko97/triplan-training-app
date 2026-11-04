import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam } from '../../../../utils/plan'
import { getSharedSession } from '../../../../services/friends/sharedSessions'

/** One shared session I'm part of (404 for anyone else). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  const s = await getSharedSession(user.id, id)
  if (!s) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  return { session: s }
})
