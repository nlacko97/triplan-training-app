import type { AsyncDataOptions } from '#app'

/**
 * Page data that survives navigation, so going back to a page shows what it
 * showed last time at once while a fresh load runs in the background
 * (stale-while-revalidate). Backed by `useState`, keyed `page:<key>`; include
 * route params in the key. Cleared on sign-out (`clearPageCache`) so the next
 * account never sees the previous one's data.
 */
export function usePageCache<T>(key: string, init: () => T) {
  return useState<T>(`page:${key}`, init)
}

export function clearPageCache() {
  // `coach-*` is the coach's thread state (useCoach), cached the same way.
  clearNuxtState((k) => k.startsWith('page:') || k.startsWith('coach-'))
}

/**
 * `useAsyncData` the app's way: never blocks navigation (`lazy`), starts from
 * the last answer for this key (so a return visit renders at once), and keeps
 * that copy fresh. Show a skeleton while `data` is still null. Don't await the
 * result in a page; awaiting is harmless here only because `lazy` resolves at once.
 */
export function useCachedAsyncData<T>(
  key: string,
  fetcher: () => Promise<T>,
  opts: Omit<AsyncDataOptions<T>, 'lazy' | 'default'> = {},
) {
  const cached = usePageCache<T | null>(`async:${key}`, () => null)
  const res = useAsyncData<T, unknown, T, never, T | null>(key, fetcher, {
    server: false,
    ...opts,
    lazy: true,
    default: () => cached.value,
  } as AsyncDataOptions<T, T, never, T | null>)
  watch(res.data, (v) => {
    if (v !== null && v !== undefined) cached.value = v as T
  })
  return res
}
