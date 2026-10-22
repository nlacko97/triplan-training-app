import type { SessionResponse, SessionUser } from '~~/shared/types/auth'

/**
 * Lightweight session probe for the client. Used by the useAuth composable.
 * Returns { user: null } when unauthenticated rather than 401 so the client
 * doesn't have to special-case errors for the common signed-out case.
 */
export default defineEventHandler((event): SessionResponse => {
  const u = event.context.auth?.user
  if (!u) return { user: null }

  const onboardedAt =
    u.onboardingCompletedAt instanceof Date
      ? u.onboardingCompletedAt.toISOString()
      : (u.onboardingCompletedAt ?? null)

  const sessionUser: SessionUser = {
    id: u.id,
    email: u.email,
    name: u.name,
    role: (u.role as SessionUser['role']) ?? 'user',
    preferredUnits: (u.preferredUnits as SessionUser['preferredUnits']) ?? 'metric',
    timezone: u.timezone ?? 'UTC',
    image: u.image ?? null,
    onboardingCompletedAt: onboardedAt,
  }
  return { user: sessionUser }
})
