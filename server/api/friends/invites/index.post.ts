import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { consumeRateLimit, RATE_LIMITS } from '../../../utils/rate-limit'
import { createInviteWithRequest } from '../../../services/friends/invites'
import type { ApiInvite } from '~~/shared/friends'

const body = z.object({ email: z.string().trim().email().max(254).optional() })

/**
 * Create an invite link. With an email the address may sign up (invite-only
 * mode) and, if it belongs to an existing user, a pending request is created
 * and the user is emailed. The response is identical either way: it never
 * reveals whether an address has an account.
 */
export default defineEventHandler(async (event): Promise<ApiInvite> => {
  const user = requireAuth(event)
  const parsed = body.safeParse((await readBody(event)) ?? {})
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Enter a valid email address.' })
  await consumeRateLimit(user.id, RATE_LIMITS.friendInviteDaily)
  return createInviteWithRequest(user.id, parsed.data.email)
})
