import type { H3Event } from 'h3'
import { requireAuth } from './require-auth'

/**
 * Use in admin-only API routes. Throws 403 if the authenticated user is not
 * an admin. Compose with requireAuth — this calls it first.
 */
export function requireAdmin(event: H3Event) {
  const user = requireAuth(event)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if ((user as any).role !== 'admin') {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  }
  return user
}

/** Non-throwing check for routes that serve everyone but show admins more. */
export function isAdminUser(user: unknown): boolean {
  return (user as { role?: string } | null)?.role === 'admin'
}
