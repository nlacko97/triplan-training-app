import { z } from 'zod/v4'
import { requireAuth } from '../../utils/require-auth'
import { removeSubscription } from '../../services/notifications/push'

const bodySchema = z.object({ endpoint: z.string().min(1).max(2000) })

/** POST /api/push/unsubscribe: turn notifications off for one device (this one, or one listed in Settings). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request.' })
  await removeSubscription(user.id, parsed.data.endpoint)
  return { ok: true }
})
