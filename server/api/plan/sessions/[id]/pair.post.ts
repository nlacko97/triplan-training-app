import { requireAuth } from '../../../../utils/require-auth'
import { resolveActiveSession } from '../../../../utils/plan'
import { pairWorkout } from '../../../../services/reconcile/pair'

/** Pair a synced workout with this session by hand. Body: `{ workoutId }` (intervals external id). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) throw createError({ statusCode: 400, statusMessage: 'Invalid session id' })
  const body = await readBody(event)
  const workoutId = typeof body?.workoutId === 'string' ? body.workoutId.trim() : ''
  if (!workoutId) throw createError({ statusCode: 400, statusMessage: 'workoutId is required' })

  const resolved = await resolveActiveSession(user.id, id)
  if (!resolved) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  const ok = await pairWorkout(user.id, resolved.planId, resolved.session, workoutId)
  if (!ok) throw createError({ statusCode: 404, statusMessage: 'Workout not found' })
  return { ok: true }
})
