import { requireAuth } from '../../../../utils/require-auth'
import { redeemInvite } from '../../../../services/friends/invites'

/** Open an invite link while logged in: becomes an accepted friendship. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const code = getRouterParam(event, 'code') ?? ''
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(code)) {
    throw createError({ statusCode: 404, statusMessage: 'This invite link is not valid.' })
  }
  return redeemInvite(code, user.id)
})
