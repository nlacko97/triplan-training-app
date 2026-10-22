import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { pushPlanSession, WorkoutPushError } from '../../../services/sync/workoutPush'
import { IntervalsIcuApiError } from '../../../services/sync/intervalsIcu'

/**
 * Push a single planned session to the user's intervals.icu calendar as a
 * WORKOUT. intervals.icu's own Garmin upload then relays it to the device.
 * Manual, one session at a time. The response says whether intervals parsed
 * the workout exactly as our preview did (`parseDiffs` empty).
 */
const bodySchema = z.object({
  sessionId: z.number().int().positive(),
})

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const body = await readBody(event)
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid push payload',
      data: parsed.error.flatten(),
    })
  }

  try {
    const result = await pushPlanSession(user.id, parsed.data.sessionId)
    return { ok: true, ...result }
  } catch (err) {
    if (err instanceof WorkoutPushError) {
      throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    }
    if (err instanceof IntervalsIcuApiError) {
      throw createError({
        statusCode: err.status === 401 ? 401 : 400,
        statusMessage: err.message,
      })
    }
    throw err
  }
})
