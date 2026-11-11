import { requireAuth } from '../../../utils/require-auth'
import { isAdminUser } from '../../../utils/require-admin'
import { getFeature, toggleVote } from '../../../services/features/service'

/** POST /api/features/:id/vote: toggle the caller's upvote (non-admins: public cards only). */
export default defineEventHandler(async (event): Promise<{ voted: boolean }> => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  const seen = Number.isInteger(id) && (await getFeature(user.id, id, { adminView: isAdminUser(user) }))
  const voted = seen ? await toggleVote(user.id, id) : null
  if (voted === null) throw createError({ statusCode: 404, statusMessage: 'Idea not found' })
  return { voted }
})
