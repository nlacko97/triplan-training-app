import { z } from 'zod'
import { eq, and, isNotNull } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { consumeRateLimit, RATE_LIMITS } from '../../../utils/rate-limit'
import { useDb, schema } from '../../../db/client'
import { requestFriend } from '../../../services/friends/friendships'

const body = z.object({ userId: z.string().trim().min(1).max(64) })

/**
 * Send a friend request to someone found through search. If they already
 * asked you, this accepts instead. They get an email (if their friendEmail
 * preference allows) and see the request on /friends and in the Home inbox.
 */
export default defineEventHandler(async (event): Promise<{ status: 'pending' | 'accepted'; friendshipId: number }> => {
  const user = requireAuth(event)
  const parsed = body.safeParse((await readBody(event)) ?? {})
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Who should get the request?' })
  const target = await useDb().query.user.findFirst({
    where: and(eq(schema.user.id, parsed.data.userId), isNotNull(schema.user.onboardingCompletedAt)),
    columns: { id: true },
  })
  if (!target) throw createError({ statusCode: 404, statusMessage: 'Person not found' })
  await consumeRateLimit(user.id, RATE_LIMITS.friendRequestDaily)
  return requestFriend(user.id, target.id)
})
