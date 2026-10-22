import { requireAuth } from '../../utils/require-auth'
import { useDb } from '../../db/client'
import {
  backfillDurability,
  listDurabilityCandidates,
  loadDurabilityCache,
} from '../../services/durability/store'
import {
  buildInterpretation,
  buildKjFade,
  buildSportSeason,
  buildTrend,
  toPoint,
} from '../../services/durability/summary'
import type {
  DurabilityRecord,
  DurabilityResponse,
  DurabilitySingleResponse,
} from '../../services/durability/types'

/** Max streams fetched per request; the Nitro task + later requests finish the rest. */
const LAZY_BACKFILL_LIMIT = 6
const RANGE_DAYS: Record<string, number> = { '90d': 90, '180d': 180, '365d': 365 }

const isoDay = (d: Date) => d.toISOString().slice(0, 10)

/**
 * GET /api/stats/durability?range=90d|180d|365d
 *   Per-activity durability points, rolling trend, season summary and
 *   plain-language interpretation. Missing activities are computed lazily
 *   (a few per request); without the cache table they are computed in memory.
 *
 * GET /api/stats/durability?externalId=…
 *   Single-activity point for the activity-page badge.
 */
export default defineEventHandler(async (event): Promise<DurabilityResponse | DurabilitySingleResponse> => {
  const user = requireAuth(event)
  const q = getQuery(event)
  const db = useDb()
  const today = new Date()

  const externalId = typeof q.externalId === 'string' ? q.externalId : null
  const days = externalId ? 3650 : (RANGE_DAYS[String(q.range ?? '180d')] ?? 180)
  const from = isoDay(new Date(today.getTime() - days * 86_400_000))
  const to = isoDay(today)

  let candidates = await listDurabilityCandidates(db, user.id, from, to)
  if (externalId) candidates = candidates.filter((c) => c.externalId === externalId)

  const cache = await loadDurabilityCache(db, user.id, candidates.map((c) => c.externalId))
  const records = new Map<string, DurabilityRecord>(cache.records)

  const missing = candidates.filter((c) => !records.has(c.externalId))
  const bf = await backfillDurability(db, user.id, missing, {
    limit: externalId ? 1 : LAZY_BACKFILL_LIMIT,
    cacheAvailable: cache.available,
  })
  for (const [id, rec] of bf.records) records.set(id, rec)

  if (externalId) {
    const c = candidates[0]
    return { point: c ? toPoint(c, records.get(c.externalId)) : null }
  }

  // Oldest first for the trend; newest-first candidates are reversed.
  const points = candidates.map((c) => toPoint(c, records.get(c.externalId))).reverse()
  const trend = buildTrend(points)
  const bike = buildSportSeason(points, 'bike')
  const run = buildSportSeason(points, 'run')
  const kjFade = buildKjFade(points)

  return {
    range: { days, from, to },
    points,
    trend,
    season: { bike, run, kjFade },
    interpretation: buildInterpretation(bike, run, kjFade, trend),
    backfill: {
      pending: Math.max(0, missing.length - bf.computed),
      computedThisRequest: bf.computed,
      cacheAvailable: cache.available,
      error: bf.error,
    },
  }
})
