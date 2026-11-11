import { requireAuth } from '../../utils/require-auth'
import { isAdminUser } from '../../utils/require-admin'
import { createFeature, getFeature } from '../../services/features/service'
import { featureCreateSchema, type ApiFeatureDetail } from '~~/shared/schemas/features'

/**
 * POST /api/features: pitch a new idea. Anyone signed in can. An athlete's idea
 * goes straight onto the public wall (an admin can hide it from its card) and
 * carries no research evidence; an admin's starts hidden until flagged public.
 */
export default defineEventHandler(async (event): Promise<{ feature: ApiFeatureDetail }> => {
  const user = requireAuth(event)
  const admin = isAdminUser(user)
  const parsed = featureCreateSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid idea', data: parsed.error.flatten() })
  }
  const input = admin ? parsed.data : { ...parsed.data, evidence: [] }
  const id = await createFeature(user.id, input, admin ? 'admin' : 'public')
  return { feature: (await getFeature(user.id, id, { adminView: admin }))! }
})
