import type { ApiFriendsList, ApiFriendsSummary, ApiSharedSession } from '~~/shared/friends'

/**
 * Shared data for the friends UI. Dates in these lists are shown relative to
 * the viewer's local "today", so they load on the client only (status 'idle'
 * during SSR counts as loading) to avoid hydration mismatches. Cached across
 * navigation (`useCachedAsyncData`): a return visit shows the last copy at once.
 */

export function useFriendsList() {
  const api = useApi()
  return useCachedAsyncData('friends-list', () => api<ApiFriendsList>('/api/friends'))
}

export function useSharedSessions() {
  const api = useApi()
  return useCachedAsyncData('friends-sessions', () =>
    api<{ upcoming: ApiSharedSession[]; invites: ApiSharedSession[] }>('/api/friends/sessions'),
  )
}

/** Counts for the Home inbox. Resolves to null on error: Home must never break on the social layer. */
export function useFriendsSummary() {
  const api = useApi()
  const { data } = useCachedAsyncData('friends-summary', () => api<ApiFriendsSummary>('/api/friends/summary').catch(() => null))
  return data
}

export function errorText(e: unknown, fallback: string): string {
  const d = (e as { data?: { statusMessage?: string; message?: string } })?.data
  return d?.statusMessage || d?.message || (e instanceof Error && e.message) || fallback
}
