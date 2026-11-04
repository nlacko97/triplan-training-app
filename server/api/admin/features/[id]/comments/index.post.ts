import { requireAdmin } from '../../../../../utils/require-admin'
import { addComment, getFeature } from '../../../../../services/features/service'
import { featureCommentSchema, type ApiFeatureDetail } from '~~/shared/schemas/features'

/** POST /api/admin/features/:id/comments: comment, build on the idea, or raise a concern. */
export default defineEventHandler(async (event): Promise<{ feature: ApiFeatureDetail }> => {
  const user = requireAdmin(event)
  const id = Number(getRouterParam(event, 'id'))
  const parsed = featureCommentSchema.safeParse(await readBody(event))
  if (!Number.isInteger(id) || !parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid comment', data: parsed.success ? undefined : parsed.error.flatten() })
  }
  if (!(await addComment(user.id, id, parsed.data))) throw createError({ statusCode: 404, statusMessage: 'Idea not found' })
  return { feature: (await getFeature(user.id, id, { adminView: true }))! }
})
