import { z } from 'zod/v4'
import { requireAuth } from '../../utils/require-auth'
import { setNotificationPrefs } from '../../services/notifications/send'

const bodySchema = z.object({
  sundayReplan: z.boolean().optional(),
  friendEmail: z.boolean().optional(),
})

/** PUT /api/notifications/prefs: change one or both switches. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid notification settings.' })
  const patch: { sundayReplan?: boolean; friendEmail?: boolean } = {}
  if (parsed.data.sundayReplan !== undefined) patch.sundayReplan = parsed.data.sundayReplan
  if (parsed.data.friendEmail !== undefined) patch.friendEmail = parsed.data.friendEmail
  return setNotificationPrefs(user.id, patch)
})
