/**
 * Shared types for the authenticated session, surfaced to the client via
 * /api/me. Avoids leaking server-only types into Vue components.
 */

export type PreferredUnits = 'metric' | 'imperial'
export type UserRole = 'user' | 'admin'

export type SessionUser = {
  id: string
  email: string
  name: string
  role: UserRole
  preferredUnits: PreferredUnits
  timezone: string
  image: string | null
  onboardingCompletedAt: string | null
}

export type SessionResponse =
  | { user: SessionUser }
  | { user: null }
