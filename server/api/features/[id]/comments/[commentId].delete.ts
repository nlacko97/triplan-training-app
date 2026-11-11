import { requireAuth } from '../../../../utils/require-auth'
import { isAdminUser } from '../../../../utils/require-admin'
import { deleteComment, getFeature } from '../../../../services/features/service'
import type { ApiFeatureDetail } from '~~/shared/schemas/features'

/** DELETE /api/features/:id/comments/:commentId: the comment's author, or any admin. */
export default defineEventHandler(async (event): Promise<{ feature: ApiFeatureDetail }> => {
  const user = requireAuth(event)
  const adminView = isAdminUser(user)
  const id = Number(getRouterParam(event, 'id'))
  const commentId = Number(getRouterParam(event, 'commentId'))
  if (
    !Number.isInteger(id) ||
    !Number.isInteger(commentId) ||
    !(await getFeature(user.id, id, { adminView })) ||
    !(await deleteComment(user.id, adminView, id, commentId))
  ) {
    throw createError({ statusCode: 404, statusMessage: 'Comment not found' })
  }
  return { feature: (await getFeature(user.id, id, { adminView }))! }
})
