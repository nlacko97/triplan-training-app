import { requireAdmin } from '../../../utils/require-admin'
import { getFeature, updateFeature } from '../../../services/features/service'
import { featureUpdateSchema, type ApiFeatureDetail } from '~~/shared/schemas/features'

/** PATCH /api/admin/features/:id: edit a card, move it along the status ladder, or flip its visibility. */
export default defineEventHandler(async (event): Promise<{ feature: ApiFeatureDetail }> => {
  const user = requireAdmin(event)
  const id = Number(getRouterParam(event, 'id'))
  const parsed = featureUpdateSchema.safeParse(await readBody(event))
  if (!Number.isInteger(id) || !parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid update', data: parsed.success ? undefined : parsed.error.flatten() })
  }
  if (!(await updateFeature(id, parsed.data))) throw createError({ statusCode: 404, statusMessage: 'Idea not found' })
  return { feature: (await getFeature(user.id, id, { adminView: true }))! }
})
