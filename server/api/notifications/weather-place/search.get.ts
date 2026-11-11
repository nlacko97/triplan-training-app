import { requireAuth } from '../../../utils/require-auth'
import { searchPlaces } from '../../../services/morningBrief/openMeteo'

/** GET /api/notifications/weather-place/search?q=cluj: town search for the forecast. */
export default defineEventHandler(async (event) => {
  requireAuth(event)
  const q = String(getQuery(event).q ?? '').trim().slice(0, 80)
  if (q.length < 2) return { results: [] }
  try {
    return { results: await searchPlaces(q) }
  } catch {
    throw createError({ statusCode: 502, statusMessage: 'Place search is unavailable right now.' })
  }
})
