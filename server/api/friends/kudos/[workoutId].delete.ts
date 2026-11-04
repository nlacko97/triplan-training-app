import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam } from '../../../utils/plan'
import { removeKudos } from '../../../services/friends/kudos'

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'workoutId'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  await removeKudos(user.id, id)
  return { ok: true }
})
