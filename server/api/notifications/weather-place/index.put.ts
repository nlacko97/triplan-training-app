import { z } from 'zod/v4'
import { requireAuth } from '../../../utils/require-auth'
import { saveWeatherPlace } from '../../../services/morningBrief/run'

const bodySchema = z.object({
  /** Null = forget the pick and use recent sessions again. */
  place: z
    .object({
      label: z.string().min(1).max(160),
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
    })
    .nullable(),
})

/** PUT /api/notifications/weather-place: pick the town the forecast is for. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid place.' })
  const p = parsed.data.place
  await saveWeatherPlace(
    user.id,
    p ? { label: p.label, lat: Math.round(p.lat * 100) / 100, lon: Math.round(p.lon * 100) / 100, source: 'manual' } : null,
  )
  return { place: p ? { label: p.label, source: 'manual' as const } : null }
})
