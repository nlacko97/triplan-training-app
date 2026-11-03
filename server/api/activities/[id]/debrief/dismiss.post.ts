import { requireAuth } from '../../../../utils/require-auth'
import { dismissDebrief } from '../../../../services/debrief/run'

/** POST /api/activities/:externalId/debrief/dismiss: hide the debrief card on Home. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing activity id' })
  return { ok: await dismissDebrief(user.id, id) }
})
