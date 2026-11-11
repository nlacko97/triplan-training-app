import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { connectGarminPersonal } from '../../../services/garmin/sync'
import { GarminApiError } from '../../../services/garmin/client'
import { setGarminAiConsent } from '../../../services/consent/garminAi'

const bodySchema = z.object({
  apiKey: z.string().trim().min(16, 'API key looks too short'),
  /** Expiry chosen when the key was created on Garmin Connect (optional). */
  expiresAt: z.string().datetime().optional(),
  /** The unticked "Let the AI coach read my Garmin data" box (Garmin agreement §15.10). */
  aiConsent: z.boolean().optional(),
})

/** Connect Garmin Connect with a Personal API key (Garmin Connect web → Personal API Key). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid Garmin key payload', data: parsed.error.flatten() })
  }
  try {
    const { timezone } = await connectGarminPersonal(
      user.id,
      parsed.data.apiKey,
      parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
    )
    if (parsed.data.aiConsent) await setGarminAiConsent(user.id, true, 'garmin_connect')
    return { ok: true, timezone }
  } catch (err) {
    if (err instanceof GarminApiError) {
      throw createError({ statusCode: 400, statusMessage: 'Garmin rejected that API key.' })
    }
    throw err
  }
})
