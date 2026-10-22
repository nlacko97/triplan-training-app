import { requireAuth } from '../../../utils/require-auth'
import { AdjustConflict, revertReadinessAdjustment } from '../../../services/adjust/service'
import type { ReadinessTodayResponse } from '../../../services/adjust/types'

/** Undo today's applied adjustment. No-op when nothing is applied. */
export default defineEventHandler(async (event): Promise<ReadinessTodayResponse> => {
  const user = requireAuth(event)
  try {
    return await revertReadinessAdjustment(user.id)
  } catch (err) {
    if (err instanceof AdjustConflict) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
