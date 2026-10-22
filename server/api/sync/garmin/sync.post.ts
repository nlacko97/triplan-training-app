import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { consumeRateLimit, RATE_LIMITS } from '../../../utils/rate-limit'
import { syncGarminUser, GarminSyncInProgressError } from '../../../services/garmin/sync'
import { GarminApiError } from '../../../services/garmin/client'

const bodySchema = z.object({
  /** Backfill from this date (YYYY-MM-DD). */
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  await consumeRateLimit(user.id, RATE_LIMITS.syncManual)
  const parsed = bodySchema.safeParse(await readBody(event).catch(() => ({})))
  try {
    const result = await syncGarminUser(user.id, { fromDate: parsed.success ? parsed.data.fromDate : undefined })
    return { ok: true, result }
  } catch (err) {
    if (err instanceof GarminSyncInProgressError) throw createError({ statusCode: 409, statusMessage: err.message })
    if (err instanceof GarminApiError) {
      throw createError({ statusCode: err.status === 401 || err.status === 403 ? 401 : 502, statusMessage: err.message })
    }
    throw createError({ statusCode: 500, statusMessage: err instanceof Error ? err.message : 'Garmin sync failed' })
  }
})
