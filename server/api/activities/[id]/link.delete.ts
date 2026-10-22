import { requireAuth } from '../../../utils/require-auth'
import { unlinkActivity } from '../../../services/workouts/activityLink'

/** Unlink the planned workout. Remembered, so auto-linking won't bring it back. */
export default defineEventHandler(async (event): Promise<{ ok: true }> => {
  const user = requireAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing activity id' })
  await unlinkActivity(user.id, id)
  return { ok: true }
})
