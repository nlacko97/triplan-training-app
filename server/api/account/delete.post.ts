import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { deleteUserAccount } from '../../services/account/export'

const bodySchema = z.object({ confirm: z.literal('DELETE') })

/**
 * Permanently deletes the signed-in user's account and all their data. The
 * client must send { confirm: 'DELETE' } (typed by the athlete).
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Type DELETE to confirm.' })
  await deleteUserAccount(user.id)
  deleteCookie(event, 'better-auth.session_token')
  deleteCookie(event, '__Secure-better-auth.session_token')
  return { ok: true }
})
