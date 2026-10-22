import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { buildPrediction, PredictorError } from '../../../services/predictor/service'
import { pushRacePlan } from '../../../services/predictor/push'
import { WorkoutPushError } from '../../../services/sync/workoutPush'
import { IntervalsIcuApiError } from '../../../services/sync/intervalsIcu'

/**
 * Push the race pacing plan (bike + run) to intervals.icu as structured
 * workouts on the race date. Manual and explicit: the UI confirms first.
 * Body: optional same what-if settings used for the prediction on screen.
 */
const bodySchema = z
  .object({ settings: z.record(z.string(), z.union([z.number(), z.boolean(), z.null()])).optional() })
  .optional()

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid race id' })
  }
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid push payload' })
  try {
    const prediction = await buildPrediction(user.id, id, (parsed.data?.settings ?? {}) as never)
    const events = await pushRacePlan(user.id, prediction)
    return { ok: true, pushed: events.map((e) => ({ name: e.name, type: e.type, date: e.start_date_local, externalId: e.external_id })) }
  } catch (err) {
    if (err instanceof PredictorError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    if (err instanceof WorkoutPushError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    if (err instanceof IntervalsIcuApiError) {
      throw createError({ statusCode: err.status === 401 ? 401 : 400, statusMessage: err.message })
    }
    throw err
  }
})
