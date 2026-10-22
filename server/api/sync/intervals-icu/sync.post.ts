import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { consumeRateLimit, RATE_LIMITS } from '../../../utils/rate-limit'
import { runSync, SyncInProgressError } from '../../../services/sync/sync'
import { IntervalsIcuApiError } from '../../../services/sync/intervalsIcu'

const bodySchema = z.object({
  windowDays: z.number().int().min(1).max(1100).optional(),
  // Force a full 90-day pull instead of the incremental window.
  full: z.boolean().optional(),
})

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  await consumeRateLimit(user.id, RATE_LIMITS.syncManual)
  const raw = await readBody(event).catch(() => ({}))
  const parsed = bodySchema.safeParse(raw)
  const { windowDays, full } = parsed.success ? parsed.data : {}
  try {
    const result = await runSync(user.id, { windowDays, full })
    return { ok: true, result }
  } catch (err) {
    if (err instanceof SyncInProgressError) {
      throw createError({ statusCode: 409, statusMessage: err.message })
    }
    if (err instanceof IntervalsIcuApiError) {
      throw createError({ statusCode: err.status === 401 ? 401 : 502, statusMessage: err.message })
    }
    const message = err instanceof Error ? err.message : 'Sync failed'
    throw createError({ statusCode: 500, statusMessage: message })
  }
})
