import { requireAuth } from '../../utils/require-auth'
import { isAdminUser } from '../../utils/require-admin'
import { listFeatures } from '../../services/features/service'
import type { ApiFeature } from '~~/shared/schemas/features'

/**
 * GET /api/features: the feature wall. Admins see every card; everyone else
 * only the cards flagged `visibility = 'public'`.
 */
export default defineEventHandler(async (event): Promise<{ features: ApiFeature[] }> => {
  const user = requireAuth(event)
  return { features: await listFeatures(user.id, { adminView: isAdminUser(user) }) }
})
