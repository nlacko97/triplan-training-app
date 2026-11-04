import { requireAuth } from '../../../utils/require-auth'
import { createSharedSession } from '../../../services/friends/sharedSessions'
import { sharedSessionCreateSchema, type ApiSharedSessionCreated } from '~~/shared/friends'

/**
 * Create a "train with…" session and invite friends. Absolute targets are a
 * warning in the response, not an error.
 */
export default defineEventHandler(async (event): Promise<ApiSharedSessionCreated & { planSessionId: number | null }> => {
  const user = requireAuth(event)
  const parsed = sharedSessionCreateSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid session' })
  }
  return createSharedSession(user.id, parsed.data)
})
