import { requireAuth } from '../../../../utils/require-auth'
import { debriefForActivity } from '../../../../services/debrief/run'

/** GET /api/activities/:externalId/debrief: the debrief and the athlete's answer, or null. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing activity id' })
  return { debrief: await debriefForActivity(user.id, id) }
})
