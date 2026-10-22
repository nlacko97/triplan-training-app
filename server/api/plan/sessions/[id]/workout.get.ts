import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam } from '../../../../utils/plan'
import { activityForPlanned } from '../../../../services/workouts/activityLink'
import { buildDescription, loadEffectiveSession, pushExternalId, workoutSportFor } from '../../../../services/sync/workoutPush'
import { sessionPushStatus } from '../../../../services/workouts/session'
import type { ApiSessionWorkout } from '~~/shared/schemas/workouts'

/**
 * A plan session as builder text. Sessions written in the builder return their
 * text. AI sessions return the text the push converter would send, as a
 * starting point to edit.
 */
export default defineEventHandler(async (event): Promise<ApiSessionWorkout> => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid session id' })
  const session = await loadEffectiveSession(user.id, id)
  if (!session) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  const sport = workoutSportFor(session.type)
  if (!sport) {
    throw createError({ statusCode: 400, statusMessage: 'The workout builder supports run and bike sessions.' })
  }
  const own = session.target?.workoutText
  return {
    session: {
      id: session.id,
      title: session.title,
      type: session.type,
      scheduledDate: session.scheduledDate,
      source: session.source,
    },
    sport,
    text: own?.trim() ? own : buildDescription(session),
    origin: own?.trim() ? 'text' : 'generated',
    push: await sessionPushStatus(user.id, session),
    activity: await activityForPlanned(user.id, pushExternalId(session.planId, session.weekNumber, session.sessionKey)),
  }
})
