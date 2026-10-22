import { refreshCurrentUser } from '../composables/useCurrentUser'

/**
 * Loads the current user during SSR so the layout doesn't flash signed-out
 * state on first render.
 */
export default defineNuxtPlugin(async () => {
  try {
    await refreshCurrentUser()
  } catch {
    // Network/handler errors shouldn't break the page render.
  }
})
