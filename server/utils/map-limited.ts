import { IntervalsIcuApiError } from '../services/sync/intervalsIcu'

/** Run `fn` over `items` with at most `limit` in flight; stops early on a 429. */
export async function mapLimited<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<{ results: (R | undefined)[]; rateLimited: boolean }> {
  const results: (R | undefined)[] = new Array(items.length)
  let next = 0
  let rateLimited = false
  async function worker() {
    while (!rateLimited) {
      const i = next++
      if (i >= items.length) return
      try {
        results[i] = await fn(items[i]!)
      } catch (err) {
        if (err instanceof IntervalsIcuApiError && err.status === 429) rateLimited = true
        results[i] = undefined
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return { results, rateLimited }
}
