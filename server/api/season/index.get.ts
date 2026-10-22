import { requireAuth } from '../../utils/require-auth'
import { loadSeason } from '../../services/season/load'
import type { SeasonResponse } from '../../services/season/types'

/**
 * Season river — one payload for the whole timeline: phase bands, races,
 * planned vs actual load per day (+ weekly aggregates), CTL/ATL/TSB with a
 * projection to the target race, HRV status dots, test/key-session markers,
 * and the planned/actual session lists the day panel needs.
 */
export default defineEventHandler(async (event): Promise<SeasonResponse> => {
  const user = requireAuth(event)
  return loadSeason(user.id)
})
