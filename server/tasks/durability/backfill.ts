import { and, eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { backfillDurability, listDurabilityCandidates, loadCredentials, loadDurabilityCache } from '../../services/durability/store'

/** Streams computed per user per run. Sequential + paced inside backfillDurability. */
const PER_USER_LIMIT = 25
const WINDOW_DAYS = 400

/**
 * Nitro scheduled task. Computes missing `activity_durability` rows for every
 * connected user (newest long sessions first). Safe to run often: it is a
 * no-op once everything is cached, and stops a user on the first 429.
 */
export default defineTask({
  meta: {
    name: 'durability:backfill',
    description: 'Compute missing per-activity durability metrics from intervals.icu streams',
  },
  async run() {
    const db = useDb()
    const configs = await db
      .select({ userId: schema.intervalsIcuConfig.userId })
      .from(schema.intervalsIcuConfig)
      .where(and(eq(schema.intervalsIcuConfig.connected, true)))
    const today = new Date()
    const to = today.toISOString().slice(0, 10)
    const from = new Date(today.getTime() - WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10)

    let computed = 0
    let pending = 0
    const errors: string[] = []
    for (const { userId } of configs) {
      try {
        const candidates = await listDurabilityCandidates(db, userId, from, to)
        const cache = await loadDurabilityCache(db, userId, candidates.map((c) => c.externalId))
        if (!cache.available) return { result: { users: 0, computed: 0, pending: 0, errors: ['activity_durability table missing'] } }
        const missing = candidates.filter((c) => !cache.records.has(c.externalId))
        const creds = await loadCredentials(db, userId)
        const r = await backfillDurability(db, userId, missing, { limit: PER_USER_LIMIT, cacheAvailable: true, creds })
        computed += r.computed
        pending += Math.max(0, missing.length - r.computed)
        if (r.error) errors.push(`${userId}: ${r.error}`)
      } catch (err) {
        errors.push(`${userId}: ${err instanceof Error ? err.message : 'failed'}`)
      }
    }
    return { result: { users: configs.length, computed, pending, errors } }
  },
})
