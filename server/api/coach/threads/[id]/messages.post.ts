import { requireAuth } from '../../../../utils/require-auth'
import { consumeRateLimit, releaseRateLimit, RATE_LIMITS } from '../../../../utils/rate-limit'
import { runThreadTurn } from '../../../../services/coachAgent/turn'
import { sendMessageInputSchema, type CoachMessageDto, type CoachThreadDto, type RateLimitStatus } from '~~/shared/schemas/coach'

/**
 * Send a message to the tool-using coach and wait for the whole reply (JSON).
 * The /coach page uses the streaming twin (`stream.post.ts`); both run
 * `runThreadTurn`. Proposal cards come back attached to the reply and are only
 * applied from the card (POST /api/coach/actions/:id/apply).
 */
export default defineEventHandler(
  async (event): Promise<{ message: CoachMessageDto; thread: CoachThreadDto; rateLimit: RateLimitStatus }> => {
    const user = requireAuth(event)
    const threadId = getRouterParam(event, 'id')
    if (!threadId) throw createError({ statusCode: 400, statusMessage: 'Missing thread id' })
    const parsed = sendMessageInputSchema.safeParse(await readBody(event))
    if (!parsed.success) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid message payload', data: parsed.error.flatten() })
    }
    const rateLimit = await consumeRateLimit(user.id, RATE_LIMITS.coachMessageDaily)
    try {
      const turn = await runThreadTurn({ userId: user.id, threadId, content: parsed.data.content })
      const message = turn.thread.messages.find((m) => m.id === turn.assistantMessageId)!
      return { message, thread: turn.thread, rateLimit }
    } catch (err) {
      await releaseRateLimit(user.id, RATE_LIMITS.coachMessageDaily)
      throw err
    }
  },
)
