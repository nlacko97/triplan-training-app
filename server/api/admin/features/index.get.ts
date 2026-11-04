import { requireAdmin } from '../../../utils/require-admin'
import { listFeatures } from '../../../services/features/service'
import type { ApiFeature } from '~~/shared/schemas/features'

/** GET /api/admin/features: every card on the feature wall, with vote and comment counts. */
export default defineEventHandler(async (event): Promise<{ features: ApiFeature[] }> => {
  const user = requireAdmin(event)
  return { features: await listFeatures(user.id, { adminView: true }) }
})
