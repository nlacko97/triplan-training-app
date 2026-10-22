import { requireAuth } from '../../../utils/require-auth'
import { loadLinkedPlanned } from '../../../services/workouts/activityLink'
import type { ApiLinkedPlanned } from '~~/shared/schemas/workouts'

/** The planned workout linked to this activity (resolved steps), or null. */
export default defineEventHandler(async (event): Promise<ApiLinkedPlanned | null> => {
  const user = requireAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing activity id' })
  return loadLinkedPlanned(user.id, id)
})
