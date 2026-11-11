import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { apiAiConsent, setGarminAiConsent } from '../../services/consent/garminAi'

const bodySchema = z.object({
  garmin: z.boolean(),
  /** Where the athlete flipped it (evidence for Garmin, §15.7). */
  source: z.enum(['settings', 'prompt']).default('settings'),
})

/** PUT /api/account/ai-consent { garmin }: give or withdraw consent for AI to read Garmin data. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid consent payload' })
  await setGarminAiConsent(user.id, parsed.data.garmin, parsed.data.source)
  return apiAiConsent(user.id)
})
