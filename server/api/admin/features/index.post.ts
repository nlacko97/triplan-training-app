import { requireAdmin } from '../../../utils/require-admin'
import { createFeature, getFeature } from '../../../services/features/service'
import { featureCreateSchema, type ApiFeatureDetail } from '~~/shared/schemas/features'

/** POST /api/admin/features: pitch a new idea. */
export default defineEventHandler(async (event): Promise<{ feature: ApiFeatureDetail }> => {
  const user = requireAdmin(event)
  const parsed = featureCreateSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid idea', data: parsed.error.flatten() })
  }
  const id = await createFeature(user.id, parsed.data)
  return { feature: (await getFeature(user.id, id, { adminView: true }))! }
})
