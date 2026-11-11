import type { ApiLearnIndex } from '~~/shared/learn/schema'

/**
 * The Learn index (article cards), fetched once per session and shared by the
 * hub, the article page and every <MetricTerm> popover. Public endpoint.
 */
let pending: Promise<ApiLearnIndex | null> | null = null

export function useLearnIndexState() {
  return useState<ApiLearnIndex | null>('learn-index', () => null)
}

export async function ensureLearnIndex(): Promise<ApiLearnIndex | null> {
  const state = useLearnIndexState()
  if (state.value) return state.value
  // The module-level promise is a client cache; never share it across SSR requests.
  if (import.meta.server) return $fetch<ApiLearnIndex>('/api/learn').catch(() => null)
  pending ??= $fetch<ApiLearnIndex>('/api/learn')
    .then((r) => (state.value = r))
    .catch(() => {
      pending = null
      return null
    })
  return pending
}


// Once per page load per ref; the server also keeps one row per athlete per day.
const tracked = new Set<string>()

/** Count an explainer open or an article read (learn_events). Fire-and-forget; anonymous readers are ignored server-side. */
export function learnTrack(kind: 'term_open' | 'article_view', ref: string) {
  if (import.meta.server) return
  // Per reader, so switching accounts without a reload still counts the new reader's opens.
  const owner = tryUseNuxtApp() ? (useCurrentUser().value?.id ?? 'anon') : 'anon'
  const key = `${owner}:${kind}:${ref}`
  if (tracked.has(key)) return
  tracked.add(key)
  $fetch('/api/learn/events', { method: 'POST', body: { kind, ref } }).catch(() => {})
}

/** Store a "Was this useful?" answer for signed-in readers; null clears it. 401 for anonymous readers is expected. */
export function learnSendFeedback(slug: string, useful: boolean | null) {
  $fetch('/api/learn/feedback', { method: 'PUT', body: { slug, useful } }).catch(() => {})
}
