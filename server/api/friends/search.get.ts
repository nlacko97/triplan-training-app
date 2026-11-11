import { requireAuth } from '../../utils/require-auth'
import { consumeRateLimit, RATE_LIMITS } from '../../utils/rate-limit'
import { searchPeople, parseSearchQuery } from '../../services/friends/search'
import type { ApiPersonSearchResult } from '~~/shared/friends'

/**
 * Friend search: `?q=` (≥ 3 characters; a full email matches exactly).
 * Never lists everyone and never returns emails (see services/friends/search.ts).
 */
export default defineEventHandler(async (event): Promise<{ results: ApiPersonSearchResult[] }> => {
  const user = requireAuth(event)
  const q = String(getQuery(event).q ?? '')
  if (!parseSearchQuery(q)) return { results: [] }
  await consumeRateLimit(user.id, RATE_LIMITS.friendSearchHourly)
  return { results: await searchPeople(user.id, q) }
})
