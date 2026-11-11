import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { visibleFriendActivities } from '../../services/friends/feed'
import { FEED_SPORTS, type ApiFeed } from '~~/shared/friends'

const query = z.object({
  before: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  sport: z.enum(FEED_SPORTS).optional(),
  owner: z.string().min(1).max(80).optional(),
})

/** Friends timeline (newest first), paged with `before`. PRIVACY lives in visibleFriendActivities. */
export default defineEventHandler(async (event): Promise<ApiFeed> => {
  const user = requireAuth(event)
  const q = query.safeParse(getQuery(event))
  if (!q.success) throw createError({ statusCode: 400, statusMessage: 'Invalid query' })
  return visibleFriendActivities(user.id, { before: q.data.before, limit: q.data.limit, sport: q.data.sport, ownerId: q.data.owner })
})
