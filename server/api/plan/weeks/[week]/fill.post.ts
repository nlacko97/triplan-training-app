import { z } from 'zod'
import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam } from '../../../../utils/plan'
import { consumeRateLimit, releaseRateLimit, RATE_LIMITS } from '../../../../utils/rate-limit'
import { fillWeek } from '../../../../services/plan/weekFill'

const bodySchema = z.object({ context: z.string().max(4000).nullish() })

/**
 * Draft one week of the active plan with AI (rolling plans). Returns the
 * draft; nothing changes in the plan until it is accepted
 * (POST /api/plan/drafts/:id/accept). One or two OpenAI calls, ~20–60 s.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const week = parseIdParam(getRouterParam(event, 'week'))
  if (!week) throw createError({ statusCode: 400, statusMessage: 'Invalid week number' })
  const parsed = bodySchema.safeParse((await readBody(event)) ?? {})
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid body', data: parsed.error.flatten() })

  await consumeRateLimit(user.id, RATE_LIMITS.weekFillDaily)
  try {
    return await fillWeek({ userId: user.id, weekNumber: week, context: parsed.data.context ?? null })
  } catch (err) {
    await releaseRateLimit(user.id, RATE_LIMITS.weekFillDaily)
    throw err
  }
})
