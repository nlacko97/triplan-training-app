/**
 * Durability I/O — candidate selection, the `activity_durability` cache and
 * the lazy stream-fetch backfill. Pure math lives in ./metrics and ./summary.
 *
 * Streams come from intervals.icu, or from the stored FIT file for Garmin
 * rows (source 'garmin', Garmin-only athletes).
 *
 * Rate limits: intervals stream fetches are strictly sequential with a pause
 * between them, and a 429 stops the batch immediately (the next request /
 * cron run picks up where this one left off).
 */
import { and, eq, gte, inArray, lte } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { decryptSecret } from '../../utils/crypto'
import { getActivityStreams, IntervalsIcuApiError, type IntervalsIcuCredentials } from '../sync/intervalsIcu'
import { loadGarminStreamFields } from '../garmin/activityStreams'
import {
  computeDurability,
  DURABILITY_ALGORITHM_VERSION,
  MIN_DURATION_SEC,
  parseIntervalsStreams,
} from './metrics'
import type { DurabilityCandidate } from './summary'
import type { DurabilityRecord, DurabilitySport } from './types'

export const STREAM_FETCH_DELAY_MS = 500

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** Long bike (≥ 90 min) and run (≥ 60 min) sessions in [fromIso, toIso], newest first. */
export async function listDurabilityCandidates(
  db: Db,
  userId: string,
  fromIso: string,
  toIso: string,
): Promise<DurabilityCandidate[]> {
  const rows = await db.query.intervalsIcuWorkouts.findMany({
    where: and(
      userLiveWorkouts(userId),
      inArray(schema.intervalsIcuWorkouts.sportType, ['bike', 'run']),
      gte(schema.intervalsIcuWorkouts.workoutDate, fromIso),
      lte(schema.intervalsIcuWorkouts.workoutDate, toIso),
    ),
    columns: { externalId: true, workoutDate: true, sportType: true, payload: true, source: true },
  })
  const out: DurabilityCandidate[] = []
  for (const r of rows) {
    const sport = r.sportType as DurabilitySport
    const p = r.payload as Record<string, unknown>
    const dur = num(p.movingTimeSec) ?? num(p.durationSec) ?? 0
    if (dur < MIN_DURATION_SEC[sport]) continue
    out.push({
      externalId: r.externalId,
      date: (typeof p.date === 'string' && p.date) || r.workoutDate || '',
      sport,
      title: typeof p.title === 'string' ? p.title : sport === 'bike' ? 'Ride' : 'Run',
      durationSec: dur,
      isTrainer: p.isTrainer === true,
      isRace: p.isRace === true,
      payloadDecoupling: num(p.decoupling),
      source: r.source,
    })
  }
  return out.sort((a, b) => b.date.localeCompare(a.date))
}

/** True when the error is Postgres "relation does not exist" (table not migrated yet). */
function isMissingTable(err: unknown): boolean {
  let e: unknown = err
  for (let depth = 0; e && depth < 4; depth++) {
    if ((e as { code?: string }).code === '42P01') return true
    e = (e as { cause?: unknown }).cause
  }
  return false
}

export type CacheLoad = { records: Map<string, DurabilityRecord>; available: boolean }

/** Cached records at the current algorithm version. Degrades to an empty, unavailable cache if the table is missing. */
export async function loadDurabilityCache(db: Db, userId: string, externalIds: string[]): Promise<CacheLoad> {
  const records = new Map<string, DurabilityRecord>()
  if (externalIds.length === 0) return { records, available: true }
  try {
    const rows = await db
      .select({
        externalId: schema.activityDurability.externalId,
        metrics: schema.activityDurability.metrics,
        algorithmVersion: schema.activityDurability.algorithmVersion,
      })
      .from(schema.activityDurability)
      .where(
        and(
          eq(schema.activityDurability.userId, userId),
          inArray(schema.activityDurability.externalId, externalIds),
        ),
      )
    for (const r of rows) {
      if (r.algorithmVersion === DURABILITY_ALGORITHM_VERSION) {
        records.set(r.externalId, r.metrics as unknown as DurabilityRecord)
      }
    }
    return { records, available: true }
  } catch (err) {
    if (isMissingTable(err)) return { records, available: false }
    throw err
  }
}

async function saveRecord(db: Db, userId: string, c: DurabilityCandidate, rec: DurabilityRecord): Promise<void> {
  const values = {
    userId,
    externalId: c.externalId,
    sport: c.sport,
    metrics: rec as unknown as Record<string, unknown>,
    algorithmVersion: DURABILITY_ALGORITHM_VERSION,
    computedAt: new Date(),
  }
  await db
    .insert(schema.activityDurability)
    .values(values)
    .onConflictDoUpdate({
      target: [schema.activityDurability.userId, schema.activityDurability.externalId],
      set: { metrics: values.metrics, sport: values.sport, algorithmVersion: values.algorithmVersion, computedAt: values.computedAt },
    })
}

export async function loadCredentials(db: Db, userId: string): Promise<IntervalsIcuCredentials | null> {
  const cfg = await db.query.intervalsIcuConfig.findFirst({
    where: and(eq(schema.intervalsIcuConfig.userId, userId), eq(schema.intervalsIcuConfig.connected, true)),
  })
  if (!cfg?.athleteId || !cfg.apiKeyEncrypted) return null
  return { athleteId: cfg.athleteId, apiKey: decryptSecret(cfg.apiKeyEncrypted) }
}

/** Fetch streams for one activity and compute its durability record. Throws on transient errors. */
export async function computeFromIntervals(
  creds: IntervalsIcuCredentials,
  c: DurabilityCandidate,
): Promise<DurabilityRecord> {
  let raw: unknown
  try {
    raw = await getActivityStreams(creds, c.externalId)
  } catch (err) {
    // Permanent: the activity has no streams upstream. Cache that.
    if (err instanceof IntervalsIcuApiError && (err.status === 404 || err.status === 422)) {
      return { status: 'unavailable', reason: 'no_streams' }
    }
    throw err
  }
  return computeFromRaw(raw, c)
}

function computeFromRaw(raw: unknown, c: DurabilityCandidate): DurabilityRecord {
  const streams = parseIntervalsStreams(raw)
  if (!streams) return { status: 'unavailable', reason: 'no_streams' }
  return computeDurability(streams, { sport: c.sport, isTrainer: c.isTrainer, isRace: c.isRace })
}

export type BackfillResult = {
  computed: number
  /** Newly computed records (also written to the cache when available). */
  records: Map<string, DurabilityRecord>
  error: string | null
  rateLimited: boolean
}

/**
 * Compute up to `limit` of `missing` (in order), sequentially, pausing
 * STREAM_FETCH_DELAY_MS between intervals fetches. Stops on 429 or a network
 * error. Garmin rows read the stored FIT file (no pause, no credentials); one
 * whose file isn't downloaded yet is reported unavailable but not cached, so
 * it's computed once the file arrives.
 */
export async function backfillDurability(
  db: Db,
  userId: string,
  missing: DurabilityCandidate[],
  opts: { limit: number; cacheAvailable: boolean; creds?: IntervalsIcuCredentials | null; delayMs?: number },
): Promise<BackfillResult> {
  const result: BackfillResult = { computed: 0, records: new Map(), error: null, rateLimited: false }
  if (missing.length === 0 || opts.limit <= 0) return result
  let creds = opts.creds
  const delay = opts.delayMs ?? STREAM_FETCH_DELAY_MS
  let fetched = 0
  for (const c of missing.slice(0, opts.limit)) {
    if (c.source === 'garmin') {
      const fields = await loadGarminStreamFields(userId, c.externalId)
      if (!fields) {
        result.records.set(c.externalId, { status: 'unavailable', reason: 'no_streams' })
        continue
      }
      const rec = computeFromRaw(fields, c)
      result.records.set(c.externalId, rec)
      result.computed++
      if (opts.cacheAvailable) await saveRecord(db, userId, c, rec)
      continue
    }
    if (creds === undefined) creds = await loadCredentials(db, userId)
    if (!creds) {
      result.error = 'intervals.icu not connected'
      break
    }
    if (fetched > 0 && delay > 0) await sleep(delay)
    fetched++
    let rec: DurabilityRecord
    try {
      rec = await computeFromIntervals(creds, c)
    } catch (err) {
      result.rateLimited = err instanceof IntervalsIcuApiError && err.status === 429
      result.error = err instanceof Error ? err.message : 'stream fetch failed'
      break
    }
    result.records.set(c.externalId, rec)
    result.computed++
    if (opts.cacheAvailable) await saveRecord(db, userId, c, rec)
  }
  return result
}
