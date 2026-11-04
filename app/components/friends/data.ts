import type { ApiFriendsList, ApiFriendsSummary, ApiSharedSession } from '~~/shared/friends'

/**
 * Shared data for the friends UI. Dates in these lists are shown relative to
 * the viewer's local "today", so they load on the client only (status 'idle'
 * during SSR counts as loading) to avoid hydration mismatches.
 */

export function useFriendsList() {
  const api = useApi()
  return useAsyncData('friends-list', () => api<ApiFriendsList>('/api/friends'), { server: false })
}

export function useSharedSessions() {
  const api = useApi()
  return useAsyncData(
    'friends-sessions',
    () => api<{ upcoming: ApiSharedSession[]; invites: ApiSharedSession[] }>('/api/friends/sessions'),
    { server: false },
  )
}

/** Counts for the Home inbox. Resolves to null on error: Home must never break on the social layer. */
export function useFriendsSummary() {
  const api = useApi()
  const { data } = useAsyncData('friends-summary', () => api<ApiFriendsSummary>('/api/friends/summary').catch(() => null), {
    server: false,
  })
  return data
}

export function errorText(e: unknown, fallback: string): string {
  const d = (e as { data?: { statusMessage?: string; message?: string } })?.data
  return d?.statusMessage || d?.message || (e instanceof Error && e.message) || fallback
}
