import type { H3Event } from 'h3'

/**
 * Use this in protected API routes:
 *   const user = requireAuth(event)
 * Throws 401 if no session.
 */
export function requireAuth(event: H3Event) {
  const user = event.context.auth?.user
  if (!user) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  return user
}
