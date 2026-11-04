import { requireAdmin } from '../../../../../utils/require-admin'
import { deleteComment, getFeature } from '../../../../../services/features/service'
import type { ApiFeatureDetail } from '~~/shared/schemas/features'

/** DELETE /api/admin/features/:id/comments/:commentId */
export default defineEventHandler(async (event): Promise<{ feature: ApiFeatureDetail }> => {
  const user = requireAdmin(event)
  const id = Number(getRouterParam(event, 'id'))
  const commentId = Number(getRouterParam(event, 'commentId'))
  if (!Number.isInteger(id) || !Number.isInteger(commentId) || !(await deleteComment(user.id, true, id, commentId))) {
    throw createError({ statusCode: 404, statusMessage: 'Comment not found' })
  }
  return { feature: (await getFeature(user.id, id, { adminView: true }))! }
})
