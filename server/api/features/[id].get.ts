import { requireAuth } from '../../utils/require-auth'
import { isAdminUser } from '../../utils/require-admin'
import { getFeature } from '../../services/features/service'
import type { ApiFeatureDetail } from '~~/shared/schemas/features'

/** GET /api/features/:id: one card with its comment thread (non-admins: public cards only). */
export default defineEventHandler(async (event): Promise<{ feature: ApiFeatureDetail }> => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  const feature = Number.isInteger(id) ? await getFeature(user.id, id, { adminView: isAdminUser(user) }) : null
  if (!feature) throw createError({ statusCode: 404, statusMessage: 'Idea not found' })
  return { feature }
})
