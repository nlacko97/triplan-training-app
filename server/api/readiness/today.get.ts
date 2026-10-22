import { requireAuth } from '../../utils/require-auth'
import { getReadinessToday } from '../../services/adjust/service'
import type { ReadinessTodayResponse } from '../../services/adjust/types'

/**
 * Today's deterministic readiness call (green/amber/red), the numbers behind
 * it and a concrete proposal for the key session. Read-only.
 */
export default defineEventHandler(async (event): Promise<ReadinessTodayResponse> => {
  const user = requireAuth(event)
  return getReadinessToday(user.id)
})
