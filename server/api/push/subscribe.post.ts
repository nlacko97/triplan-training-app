import { z } from 'zod/v4'
import { requireAuth } from '../../utils/require-auth'
import { deviceLabelFrom, pushEnabled, saveSubscription } from '../../services/notifications/push'

const bodySchema = z.object({
  endpoint: z.url().max(2000).refine((u) => u.startsWith('https://'), 'Push endpoints are https'),
  keys: z.object({ p256dh: z.string().min(16).max(200), auth: z.string().min(8).max(100) }),
})

/** POST /api/push/subscribe: turn on notifications for this device (the browser's PushSubscription JSON). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  if (!pushEnabled()) throw createError({ statusCode: 503, statusMessage: 'Push notifications are not set up on this server.' })
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid push subscription.' })
  await saveSubscription(user.id, parsed.data, deviceLabelFrom(getHeader(event, 'user-agent')))
  return { ok: true }
})
