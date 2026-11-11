import { requireAuth } from '../../../utils/require-auth'
import { resolveWeatherPlace } from '../../../services/morningBrief/run'

/** GET /api/notifications/weather-place: where the brief's forecast is for (label only). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const p = await resolveWeatherPlace(user.id).catch(() => null)
  return { place: p ? { label: p.label, source: p.source } : null }
})
