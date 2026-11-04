import { inviteInfo } from '../../../services/friends/invites'
import type { ApiInviteInfo } from '~~/shared/friends'

/**
 * PUBLIC (works logged out): who invited you. Returns the inviter's first name
 * and avatar only, never an email or full name, and whether the code is valid.
 */
export default defineEventHandler(async (event): Promise<ApiInviteInfo> => {
  const code = getRouterParam(event, 'code') ?? ''
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(code)) return { valid: false, inviter: null }
  return inviteInfo(code, event.context.auth?.user?.id ?? null)
})
