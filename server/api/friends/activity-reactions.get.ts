import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { reactionsOnMyActivity } from '../../services/friends/reactions'
import type { ApiReactionGivers } from '~~/shared/friends'

const query = z.object({ externalId: z.string().min(1).max(80) })

/** Who reacted to MY activity (first names only), for the activity page. */
export default defineEventHandler(async (event): Promise<ApiReactionGivers> => {
  const user = requireAuth(event)
  const q = query.safeParse(getQuery(event))
  if (!q.success) throw createError({ statusCode: 400, statusMessage: 'Invalid query' })
  return reactionsOnMyActivity(user.id, q.data.externalId)
})
