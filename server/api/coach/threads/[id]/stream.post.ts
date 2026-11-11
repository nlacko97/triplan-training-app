import { requireAuth } from '../../../../utils/require-auth'
import { consumeRateLimit, releaseRateLimit, RATE_LIMITS } from '../../../../utils/rate-limit'
import { runThreadTurn } from '../../../../services/coachAgent/turn'
import { assertAiAvailable } from '../../../../services/consent/garminAi'
import { sendMessageInputSchema } from '~~/shared/schemas/coach'

/**
 * POST /api/coach/threads/:id/stream { content }: the coach's reply as
 * server-sent events, so the /coach page shows tool progress and text as it
 * arrives.
 *
 *   event: tool   data: { name, label }        a tool call started
 *   event: delta  data: { text }               reply text
 *   event: reset  data: {}                     drop the text so far (number check rewrite)
 *   event: done   data: { thread, messageId, rateLimit, meta }
 *   event: error  data: { message }
 *
 * Validation and the rate limit run before the stream opens, so those fail as
 * normal HTTP errors. The turn finishes and is stored even if the client
 * disconnects mid-stream.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const threadId = getRouterParam(event, 'id')
  if (!threadId) throw createError({ statusCode: 400, statusMessage: 'Missing thread id' })
  const parsed = sendMessageInputSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid message payload', data: parsed.error.flatten() })
  }
  // Before the stream opens, so a missing Garmin AI consent is a plain 403 the page can show.
  await assertAiAvailable(user.id)
  const rateLimit = await consumeRateLimit(user.id, RATE_LIMITS.coachMessageDaily)

  const stream = createEventStream(event)
  let open = true
  stream.onClosed(() => {
    open = false
  })
  const push = (name: string, data: unknown) => {
    if (open) void stream.push({ event: name, data: JSON.stringify(data) }).catch(() => {})
  }

  void (async () => {
    try {
      const turn = await runThreadTurn({
        userId: user.id,
        threadId,
        content: parsed.data.content,
        onEvent: (e) =>
          e.type === 'text'
            ? push('delta', { text: e.delta })
            : e.type === 'reset'
              ? push('reset', {})
              : push('tool', { name: e.name, label: e.label }),
      })
      push('done', {
        thread: turn.thread,
        messageId: turn.assistantMessageId,
        rateLimit,
        meta: { model: turn.result.model, latencyMs: turn.result.latencyMs, costUsd: turn.result.costUsd, fallback: turn.fallback },
      })
    } catch (err) {
      await releaseRateLimit(user.id, RATE_LIMITS.coachMessageDaily)
      const message =
        (err as { statusMessage?: string }).statusMessage ?? (err instanceof Error ? err.message : 'Coach error.')
      console.error('[coach] turn failed:', err)
      push('error', { message })
    } finally {
      if (open) await stream.close().catch(() => {})
    }
  })()

  return stream.send()
})
