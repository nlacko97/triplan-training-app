import { createAuthClient } from 'better-auth/vue'

/**
 * Browser-side better-auth client. Methods of note:
 *   authClient.signIn.email({ email, password })
 *   authClient.signIn.social({ provider: 'google' })
 *   authClient.signUp.email({ email, password, name })
 *   authClient.signOut()
 *   authClient.useSession() // reactive
 *
 * Lazily resolves the base URL because the client is also imported in SSR
 * where window doesn't exist — we read it from public runtime config instead.
 */
let _client: ReturnType<typeof createAuthClient> | undefined

function resolveBaseURL(): string {
  if (typeof window !== 'undefined') return window.location.origin
  const cfg = useRuntimeConfig()
  return cfg.public.appUrl ?? 'http://localhost:3000'
}

export function useAuthClient() {
  if (!_client) {
    _client = createAuthClient({ baseURL: resolveBaseURL() })
  }
  return _client
}

// Convenience for callers that want a stable reference and already run after
// runtime config is available (i.e., inside <script setup> bodies, route
// middleware, or page methods).
export const authClient: ReturnType<typeof createAuthClient> = new Proxy({} as ReturnType<typeof createAuthClient>, {
  get(_target, prop) {
    return (useAuthClient() as unknown as Record<string | symbol, unknown>)[prop]
  },
})
