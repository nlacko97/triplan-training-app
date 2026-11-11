/**
 * Global gate: authenticated users who haven't completed the onboarding wizard
 * are redirected to /onboarding. Once `onboardingCompletedAt` is set, all
 * routes are open and the wizard pages remain available manually (for users
 * who want to re-run setup).
 *
 * Public routes (login/register) and the onboarding flow itself bypass the gate.
 */
import { useCurrentUser } from '../composables/useCurrentUser'

const PUBLIC_PATHS = new Set(['/login', '/register', '/privacy', '/terms', '/legal'])

export default defineNuxtRouteMiddleware((to) => {
  const user = useCurrentUser()
  if (!user.value) return // page-level auth middleware handles redirect-to-login
  if (user.value.onboardingCompletedAt) return
  if (PUBLIC_PATHS.has(to.path) || to.path.startsWith('/welcome')) return
  if (to.path.startsWith('/onboarding')) return
  // A brand-new user can accept a friend invite before finishing onboarding.
  if (to.path.startsWith('/invite/')) return
  // Learn articles are public reading, mid-onboarding included.
  if (to.path === '/learn' || to.path.startsWith('/learn/')) return
  // Public Season Wrapped links must open for anyone, mid-onboarding included.
  if (to.path.startsWith('/wrapped/s/')) return

  return navigateTo('/onboarding')
})
