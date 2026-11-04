import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam } from '../../../utils/plan'
import { giveKudos } from '../../../services/friends/kudos'

/** Kudos on a friend's activity (needs: accepted friend sharing at least `sessions`). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'workoutId'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  await giveKudos(user.id, id)
  return { ok: true }
})
