import { useCurrentUser } from '../composables/useCurrentUser'

/**
 * Route middleware. Apply to a page with:
 *   definePageMeta({ middleware: 'auth' })
 * Redirects to /login when no session.
 */
export default defineNuxtRouteMiddleware((to) => {
  const user = useCurrentUser()
  if (!user.value) {
    return navigateTo({ path: '/login', query: { next: to.fullPath } })
  }
})
