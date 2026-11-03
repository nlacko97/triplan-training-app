import { requireAuth } from '../../utils/require-auth'
import { loadSeason } from '../../services/season/load'
import { SEASON_HARD_MAX_HISTORY_DAYS } from '../../services/season/build'
import type { SeasonResponse } from '../../services/season/types'

/**
 * Season river — one payload for the whole timeline: phase bands, races,
 * planned vs actual load per day (+ weekly aggregates), CTL/ATL/TSB with a
 * projection to the target race, HRV status dots, test/key-session markers,
 * and the planned/actual session lists the day panel needs. Archived plans
 * contribute their phases and planned sessions for the dates they covered.
 */
export default defineEventHandler(async (event): Promise<SeasonResponse> => {
  const user = requireAuth(event)
  const q = getQuery(event)
  // `history` = days of past to show (28–1095); `race` = picked race id.
  const history = Number(q.history)
  const race = Number(q.race)
  return loadSeason(user.id, {
    historyDays: Number.isFinite(history) && history > 0 ? Math.min(Math.max(Math.round(history), 28), SEASON_HARD_MAX_HISTORY_DAYS) : undefined,
    raceId: Number.isInteger(race) && race > 0 ? race : null,
  })
})
