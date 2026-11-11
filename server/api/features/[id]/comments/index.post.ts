import { requireAuth } from '../../../../utils/require-auth'
import { isAdminUser } from '../../../../utils/require-admin'
import { addComment, getFeature } from '../../../../services/features/service'
import { featureCommentSchema, type ApiFeatureDetail } from '~~/shared/schemas/features'

/** POST /api/features/:id/comments: comment, build on the idea, or raise a concern. */
export default defineEventHandler(async (event): Promise<{ feature: ApiFeatureDetail }> => {
  const user = requireAuth(event)
  const adminView = isAdminUser(user)
  const id = Number(getRouterParam(event, 'id'))
  const parsed = featureCommentSchema.safeParse(await readBody(event))
  if (!Number.isInteger(id) || !parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid comment', data: parsed.success ? undefined : parsed.error.flatten() })
  }
  if (!(await getFeature(user.id, id, { adminView })) || !(await addComment(user.id, id, parsed.data))) {
    throw createError({ statusCode: 404, statusMessage: 'Idea not found' })
  }
  return { feature: (await getFeature(user.id, id, { adminView }))! }
})
