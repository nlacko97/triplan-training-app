import { requireAuth } from '../../../../utils/require-auth'
import { saveFeel } from '../../../../services/debrief/run'
import { debriefFeelSchema } from '~~/shared/schemas/debrief'

/** POST /api/activities/:externalId/debrief/feel { rpe, note, saveAs? }: "how did it feel?". */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing activity id' })
  const parsed = debriefFeelSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid answer' })
  }
  const debrief = await saveFeel(user.id, id, parsed.data)
  if (!debrief) throw createError({ statusCode: 404, statusMessage: 'Activity not found' })
  return { debrief }
})
