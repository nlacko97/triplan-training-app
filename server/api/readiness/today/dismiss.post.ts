import { requireAuth } from '../../../utils/require-auth'
import { AdjustConflict, dismissReadiness } from '../../../services/adjust/service'
import type { ReadinessTodayResponse } from '../../../services/adjust/types'

/** Hide today's suggestion. Idempotent; refuses while an adjustment is applied. */
export default defineEventHandler(async (event): Promise<ReadinessTodayResponse> => {
  const user = requireAuth(event)
  try {
    return await dismissReadiness(user.id)
  } catch (err) {
    if (err instanceof AdjustConflict) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
