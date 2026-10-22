import { requireAuth } from '../../utils/require-auth'
import { buildRecords } from '../../services/records/build'

/**
 * PR wall: season-best and all-time-best cards (bike power, run/swim bests,
 * longest sessions, biggest week, streak, peak CTL). Cached 10 min per user;
 * `?fresh=1` bypasses the cache.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const q = getQuery(event)
  return buildRecords(user.id, { fresh: q.fresh === '1' })
})
