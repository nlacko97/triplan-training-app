import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { kudosOnMyActivity } from '../../services/friends/kudos'
import type { ApiKudosGivers } from '~~/shared/friends'

const query = z.object({ externalId: z.string().min(1).max(80) })

/** Who gave kudos on MY activity (first names only), for the activity page. */
export default defineEventHandler(async (event): Promise<ApiKudosGivers> => {
  const user = requireAuth(event)
  const q = query.safeParse(getQuery(event))
  if (!q.success) throw createError({ statusCode: 400, statusMessage: 'Invalid query' })
  return kudosOnMyActivity(user.id, q.data.externalId)
})
