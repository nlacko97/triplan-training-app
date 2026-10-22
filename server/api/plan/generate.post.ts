import { requireAuth } from '../../utils/require-auth'
import { generatePlan } from '../../services/plan/generator'
import { consumeRateLimit, releaseRateLimit, RATE_LIMITS } from '../../utils/rate-limit'
import { planGenerationInputSchema } from '~~/shared/schemas/plan'

/**
 * Synchronous AI plan generation. Takes ~10–60s depending on plan length, but
 * we accept the latency for v3 — no job queue yet. Front-end shows a spinner.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const body = await readBody(event)

  const parsed = planGenerationInputSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid plan generation input',
      data: parsed.error.flatten(),
    })
  }

  // Consume up-front (so concurrent requests can't both slip past the limit),
  // but refund if anything after that fails — a 150 s OpenAI call that errors
  // out must not burn the user's daily/weekly quota.
  await consumeRateLimit(user.id, RATE_LIMITS.planGenerationDaily)
  try {
    await consumeRateLimit(user.id, RATE_LIMITS.planGenerationWeekly)
  } catch (err) {
    await releaseRateLimit(user.id, RATE_LIMITS.planGenerationDaily)
    throw err
  }

  try {
    const result = await generatePlan(user.id, parsed.data)
    return { planId: result.planId, weeksCount: result.weeksCount }
  } catch (err) {
    await Promise.all([
      releaseRateLimit(user.id, RATE_LIMITS.planGenerationDaily),
      releaseRateLimit(user.id, RATE_LIMITS.planGenerationWeekly),
    ])
    throw err
  }
})
