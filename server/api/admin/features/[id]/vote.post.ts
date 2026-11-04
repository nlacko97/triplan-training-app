import { requireAdmin } from '../../../../utils/require-admin'
import { toggleVote } from '../../../../services/features/service'

/** POST /api/admin/features/:id/vote: toggle the caller's upvote. */
export default defineEventHandler(async (event): Promise<{ voted: boolean }> => {
  const user = requireAdmin(event)
  const id = Number(getRouterParam(event, 'id'))
  const voted = Number.isInteger(id) ? await toggleVote(user.id, id) : null
  if (voted === null) throw createError({ statusCode: 404, statusMessage: 'Idea not found' })
  return { voted }
})
