import { requireAdmin } from '../../../utils/require-admin'
import { getFeature } from '../../../services/features/service'
import type { ApiFeatureDetail } from '~~/shared/schemas/features'

/** GET /api/admin/features/:id: one card with its comment thread. */
export default defineEventHandler(async (event): Promise<{ feature: ApiFeatureDetail }> => {
  const user = requireAdmin(event)
  const id = Number(getRouterParam(event, 'id'))
  const feature = Number.isInteger(id) ? await getFeature(user.id, id, { adminView: true }) : null
  if (!feature) throw createError({ statusCode: 404, statusMessage: 'Idea not found' })
  return { feature }
})
