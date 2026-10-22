import type { SessionResponse, SessionUser } from '~~/shared/types/auth'

/**
 * Reactive current-user fetcher backed by /api/me.
 * `null` while loading, `null` after load when unauthenticated, `SessionUser` otherwise.
 */
export function useCurrentUser() {
  return useState<SessionUser | null>('current-user', () => null)
}

export async function refreshCurrentUser() {
  const state = useCurrentUser()
  // SSR: forward the incoming request's cookies to the internal API so the
  // session is visible. On the client, `$fetch` already sends them automatically.
  const headers = import.meta.server ? useRequestHeaders(['cookie']) : undefined
  const data = await $fetch<SessionResponse>('/api/me', { headers })
  state.value = data.user
  return state.value
}
