import { eq, and, lt, gte, lte, inArray, isNull, notInArray, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { decryptSecret } from '../../utils/crypto'
import { localTodayIso, addDaysIso } from '../../utils/date-tz'
import {
  getActivities,
  getAthlete,
  getWellness,
  IntervalsIcuApiError,
  type IntervalsIcuCredentials,
  type RawActivity,
  type RawWellness,
} from './intervalsIcu'
import { normalizeActivity, normalizeWellness, type Activity, type Wellness } from './normalize'
import { fetchFitSummary, isCurrentFitSummary, type FitSummary } from './fitSummary'
import { retireGarminProjection } from '../garmin/project'
import { afterActivitySync } from '../debrief/run'
import { analyseNewRuns, loadTrackFixes } from '../track/analyse'
import { applyTrackFix } from '~~/shared/track/fix'

/**
 * Orchestrates a sync run for one user:
 *   1. Take the per-user lock (a 'running' sync_jobs row, enforced by the
 *      sync_jobs_one_running partial unique index).
 *   2. Resolve the window in the athlete's timezone — incremental by default.
 *   3. Pull activities + wellness, batch-upsert normalized payload + raw JSON.
 *   4. Tombstone activities intervals.icu no longer returns inside the window.
 *   5. Update sync_jobs + intervals_icu_config status, then reconcile.
 *
 * Idempotent — re-running just overwrites the latest payloads. Tombstoned
 * rows are never resurrected by a user-initiated delete; upstream tombstones
 * are cleared if the activity reappears.
 *
 * Reconcile: we reconcile here after every successful sync (needed for manual
 * syncs to update plan matches immediately). The scheduled reconcile task
 * also runs on its own cron — the overlap is harmless and left in place.
 */

export type SyncResult = {
  jobId: number
  activitiesSynced: number
  wellnessSynced: number
  activitiesTombstoned: number
  windowDays: number
  oldest: string
  newest: string
  startedAt: string
  finishedAt: string
}

export type SyncOptions = {
  /** Explicit window override (e.g. a manual 365-day backfill). */
  windowDays?: number
  /** Force a full FULL_WINDOW_DAYS pull even when an incremental would do. */
  full?: boolean
}

/** Thrown when another sync for the same user is already running. */
export class SyncInProgressError extends Error {
  constructor() {
    super('A sync is already running for this account.')
    this.name = 'SyncInProgressError'
  }
}

export const FULL_WINDOW_DAYS = 90
const MIN_WINDOW_DAYS = 14
const OVERLAP_DAYS = 7
const MAX_WINDOW_DAYS = 1100
const STALE_LOCK_MS = 10 * 60 * 1000
const UPSERT_CHUNK = 500
/** Original-file downloads per sync run (≈300 KB each); the rest catch up next run. */
const FIT_FETCHES_PER_SYNC = 25

/**
 * Every activity with a recorded file gets its device summary: elevation, Garmin
 * training effect / sweat loss / respiration, run dynamics per lap, swim lengths.
 */
export function wantsFitSummary(raw: RawActivity): boolean {
  if (raw.file_type === undefined || raw.file_type === null) {
    return typeof raw.distance === 'number' && raw.distance > 0
  }
  return true
}

/**
 * Device summaries for this batch: stored ones are reused (a FIT file never
 * changes); missing ones are downloaded, newest first, up to the cap.
 */
async function loadFitSummaries(
  userId: string,
  creds: IntervalsIcuCredentials,
  rawActivities: RawActivity[],
): Promise<Map<string, FitSummary>> {
  const W = schema.intervalsIcuWorkouts
  const ids = rawActivities.map((r) => String(r.id))
  const out = new Map<string, FitSummary>()
  for (const batch of chunk(ids, UPSERT_CHUNK)) {
    const rows = await useDb()
      .select({ externalId: W.externalId, fitSummary: W.fitSummary })
      .from(W)
      .where(and(eq(W.userId, userId), inArray(W.externalId, batch)))
    for (const r of rows) {
      const f = r.fitSummary as unknown as FitSummary | null
      // Stale (pre-v2) summaries stay usable for elevation but are refetched below.
      if (f) out.set(r.externalId, f)
    }
  }
  const missing = rawActivities
    .filter((r) => wantsFitSummary(r) && !isCurrentFitSummary(out.get(String(r.id))))
    .sort((a, b) => String(b.start_date_local ?? '').localeCompare(String(a.start_date_local ?? '')))
    .slice(0, FIT_FETCHES_PER_SYNC)
  for (const r of missing) {
    try {
      out.set(String(r.id), await fetchFitSummary(creds, String(r.id)))
    } catch (err) {
      // Rate-limited / network: stop fetching, keep intervals' figures for now.
      console.warn('[sync] FIT summary fetch stopped:', err instanceof Error ? err.message : err)
      break
    }
  }
  return out
}
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Window size for a run. Incremental = days since lastSync + a 7-day overlap
 * (catches late uploads and edits to recent activities), never below 14.
 * First sync, or an explicit `full`, pulls FULL_WINDOW_DAYS.
 */
export function resolveWindowDays(lastSync: Date | null, now: Date, options: SyncOptions = {}): number {
  if (options.windowDays) return Math.min(options.windowDays, MAX_WINDOW_DAYS)
  if (options.full || !lastSync) return FULL_WINDOW_DAYS
  const sinceLast = Math.ceil((now.getTime() - lastSync.getTime()) / DAY_MS)
  return Math.min(Math.max(sinceLast + OVERLAP_DAYS, MIN_WINDOW_DAYS), MAX_WINDOW_DAYS)
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null
  return e?.code === '23505' || e?.cause?.code === '23505'
}

/**
 * Resolve the athlete's IANA timezone: stored column → cached athlete_info →
 * fetch from intervals.icu (and persist). Failure falls back to UTC (null).
 */
async function resolveTimezone(
  userId: string,
  config: typeof schema.intervalsIcuConfig.$inferSelect,
  creds: IntervalsIcuCredentials,
): Promise<string | null> {
  if (config.timezone) return config.timezone
  const db = useDb()
  let tz = typeof config.athleteInfo?.timezone === 'string' ? config.athleteInfo.timezone : null
  let athleteInfo = config.athleteInfo
  if (!tz) {
    try {
      const athlete = await getAthlete(creds)
      tz = typeof athlete.timezone === 'string' ? athlete.timezone : null
      athleteInfo = athlete as Record<string, unknown>
    } catch (err) {
      console.warn(`[sync] user=${userId} could not fetch athlete timezone:`, err)
      return null
    }
  }
  if (tz) {
    await db
      .update(schema.intervalsIcuConfig)
      .set({ timezone: tz, athleteInfo })
      .where(eq(schema.intervalsIcuConfig.userId, userId))
  }
  return tz
}

/**
 * Take the per-user lock. 'running' jobs older than STALE_LOCK_MS are assumed
 * dead (process crashed mid-sync) and marked failed so they stop blocking.
 */
async function acquireJob(userId: string, now: Date, stats: Record<string, unknown>) {
  const db = useDb()
  const staleBefore = new Date(now.getTime() - STALE_LOCK_MS)
  await db
    .update(schema.syncJobs)
    .set({ status: 'failed', finishedAt: now, error: 'Stale lock: sync never finished' })
    .where(
      and(
        eq(schema.syncJobs.userId, userId),
        eq(schema.syncJobs.type, 'intervals_icu'),
        eq(schema.syncJobs.status, 'running'),
        lt(sql`coalesce(${schema.syncJobs.startedAt}, ${schema.syncJobs.createdAt})`, staleBefore),
      ),
    )

  try {
    const [job] = await db
      .insert(schema.syncJobs)
      .values({ userId, type: 'intervals_icu', status: 'running', startedAt: now, stats })
      .returning()
    if (!job) throw new Error('Failed to create sync job')
    return job
  } catch (err) {
    if (isUniqueViolation(err)) throw new SyncInProgressError()
    throw err
  }
}

async function upsertActivities(
  userId: string,
  items: { activity: Activity; raw: RawActivity; fit?: FitSummary | null }[],
  syncedAt: Date,
): Promise<void> {
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  // Dedupe by externalId — a duplicate inside one INSERT … ON CONFLICT
  // statement is a hard Postgres error.
  const byId = new Map(items.map((i) => [i.activity.externalId, i]))
  const rows = [...byId.values()].map(({ activity, raw, fit }) => ({
    userId,
    externalId: activity.externalId,
    workoutDate: activity.date || null,
    sportType: activity.sport,
    payload: activity as unknown as Record<string, unknown>,
    raw: raw as Record<string, unknown>,
    fitSummary: (fit ?? null) as Record<string, unknown> | null,
    syncedAt,
  }))
  for (const batch of chunk(rows, UPSERT_CHUNK)) {
    await db
      .insert(W)
      .values(batch)
      .onConflictDoUpdate({
        target: [W.userId, W.externalId],
        set: {
          workoutDate: sql`excluded.workout_date`,
          sportType: sql`excluded.sport_type`,
          payload: sql`excluded.payload`,
          raw: sql`excluded.raw`,
          // Never drop a stored device summary for a null from this batch.
          fitSummary: sql`coalesce(excluded.fit_summary, ${W.fitSummary})`,
          syncedAt: sql`excluded.synced_at`,
          // User deletes stick; an upstream tombstone is lifted if the
          // activity shows up again (e.g. it was transiently missing).
          deletedAt: sql`case when ${W.deletedReason} = 'upstream' then null else ${W.deletedAt} end`,
          deletedReason: sql`case when ${W.deletedReason} = 'upstream' then null else ${W.deletedReason} end`,
        },
      })
  }
}

async function upsertWellness(
  userId: string,
  items: { entry: Wellness; raw: RawWellness }[],
  syncedAt: Date,
): Promise<void> {
  const db = useDb()
  const T = schema.intervalsIcuWellness
  const byDate = new Map(items.map((i) => [i.entry.date, i]))
  const rows = [...byDate.values()].map(({ entry, raw }) => ({
    userId,
    entryDate: entry.date,
    payload: entry as unknown as Record<string, unknown>,
    raw: raw as Record<string, unknown>,
    syncedAt,
  }))
  for (const batch of chunk(rows, UPSERT_CHUNK)) {
    await db
      .insert(T)
      .values(batch)
      .onConflictDoUpdate({
        target: [T.userId, T.entryDate],
        set: {
          payload: sql`excluded.payload`,
          raw: sql`excluded.raw`,
          syncedAt: sql`excluded.synced_at`,
        },
      })
  }
}

/**
 * Upstream deletions: any live row inside [oldest, newest] whose externalId
 * intervals.icu didn't return was deleted (or merged) upstream. We tombstone
 * rather than hard-delete so reconciliation history stays explainable and a
 * transient upstream gap self-heals on the next sync.
 *
 * Guard: an empty upstream response with local rows present looks like an API
 * glitch, not a mass deletion — skip tombstoning in that case.
 */
async function tombstoneMissing(
  userId: string,
  oldest: string,
  newest: string,
  seenIds: string[],
  now: Date,
): Promise<number> {
  if (seenIds.length === 0) return 0
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  const gone = await db
    .update(W)
    .set({ deletedAt: now, deletedReason: 'upstream' })
    .where(
      and(
        eq(W.userId, userId),
        eq(W.source, 'intervals'),
        isNull(W.deletedAt),
        gte(W.workoutDate, oldest),
        lte(W.workoutDate, newest),
        notInArray(W.externalId, seenIds),
      ),
    )
    .returning({ id: W.id })
  return gone.length
}

export async function runSync(userId: string, options: SyncOptions = {}): Promise<SyncResult> {
  const db = useDb()

  const config = await db.query.intervalsIcuConfig.findFirst({
    where: eq(schema.intervalsIcuConfig.userId, userId),
  })
  if (!config || !config.athleteId || !config.apiKeyEncrypted) {
    throw new Error('intervals.icu is not connected.')
  }

  const creds: IntervalsIcuCredentials = {
    athleteId: config.athleteId,
    apiKey: decryptSecret(config.apiKeyEncrypted),
  }

  const now = new Date()
  const windowDays = resolveWindowDays(config.lastSync, now, options)
  const timezone = await resolveTimezone(userId, config, creds)
  const newest = localTodayIso(timezone)
  const oldest = addDaysIso(newest, -windowDays)

  const job = await acquireJob(userId, now, { windowDays, oldest, newest, timezone })

  // Mark config as syncing
  await db
    .update(schema.intervalsIcuConfig)
    .set({ syncStatus: 'syncing', syncError: null, updatedAt: now })
    .where(eq(schema.intervalsIcuConfig.userId, userId))
  // intervals.icu is the source now: hide rows projected from a direct Garmin sync.
  await retireGarminProjection(userId)

  try {
    const [rawActivities, rawWellness] = await Promise.all([
      getActivities(creds, oldest, newest),
      getWellness(creds, oldest, newest),
    ])

    const syncedAtIso = new Date().toISOString()
    const syncedAt = new Date(syncedAtIso)
    const fits = await loadFitSummaries(userId, creds, rawActivities)
    // Re-apply stored track corrections so a re-sync never undoes them.
    const tracks = await loadTrackFixes(userId, rawActivities.map((r) => String(r.id)))
    const activities = rawActivities.map((raw) => {
      const fit = fits.get(String(raw.id)) ?? null
      return { activity: applyTrackFix(normalizeActivity(raw, syncedAtIso, fit), tracks.get(String(raw.id))), raw, fit }
    })
    const wellness = rawWellness.flatMap((raw) => {
      const entry = normalizeWellness(raw, syncedAtIso)
      return entry ? [{ entry, raw }] : []
    })

    await upsertActivities(userId, activities, syncedAt)
    await upsertWellness(userId, wellness, syncedAt)
    const activitiesTombstoned = await tombstoneMissing(
      userId,
      oldest,
      newest,
      activities.map((a) => a.activity.externalId),
      syncedAt,
    )

    const finishedAt = new Date()
    const stats = {
      windowDays,
      oldest,
      newest,
      timezone,
      activitiesSynced: activities.length,
      wellnessSynced: wellness.length,
      activitiesTombstoned,
    }
    await db
      .update(schema.syncJobs)
      .set({ status: 'succeeded', finishedAt, stats })
      .where(eq(schema.syncJobs.id, job.id))

    await db
      .update(schema.intervalsIcuConfig)
      .set({
        syncStatus: 'ok',
        syncError: null,
        lastSync: finishedAt,
        updatedAt: finishedAt,
      })
      .where(eq(schema.intervalsIcuConfig.userId, userId))

    // Link activities to the workouts they were done from. Best effort.
    try {
      const { autoLinkActivities } = await import('../workouts/activityLink')
      await autoLinkActivities(userId, creds, { since: oldest, until: newest })
    } catch (err) {
      console.error('[sync] activity↔workout linking failed:', err)
    }

    // Reconcile immediately after a successful sync. Failure is swallowed —
    // a stale reconciliation is acceptable; a failed sync isn't.
    try {
      const { runReconciliation } = await import('../reconcile/run')
      await runReconciliation(userId)
    } catch (err) {
      console.error('[sync] post-sync reconciliation failed:', err)
    }

    // In the background: correct new track runs first, so debriefs read the
    // corrected distances, then queue and write post-activity debriefs.
    void analyseNewRuns(userId)
      .catch((err) => console.error('[sync] track correction failed:', err))
      .finally(() => afterActivitySync(userId))

    return {
      jobId: job.id,
      activitiesSynced: activities.length,
      wellnessSynced: wellness.length,
      activitiesTombstoned,
      windowDays,
      oldest,
      newest,
      startedAt: now.toISOString(),
      finishedAt: finishedAt.toISOString(),
    }
  } catch (err) {
    const finishedAt = new Date()
    const message =
      err instanceof IntervalsIcuApiError
        ? err.message
        : err instanceof Error
          ? err.message
          : 'Unknown sync error'

    await db
      .update(schema.syncJobs)
      .set({ status: 'failed', finishedAt, error: message })
      .where(eq(schema.syncJobs.id, job.id))

    await db
      .update(schema.intervalsIcuConfig)
      .set({ syncStatus: 'error', syncError: message, updatedAt: finishedAt })
      .where(eq(schema.intervalsIcuConfig.userId, userId))

    throw err
  }
}

/**
 * Used by the scheduled sync — finds users with connected intervals.icu and
 * triggers a sync for each. Errors are logged + isolated so one bad config
 * doesn't break others. A user whose manual sync is already running is
 * skipped, not failed.
 */
export async function runScheduledSyncs(): Promise<{ ran: number; failed: number; skipped: number }> {
  const db = useDb()
  const targets = await db.query.intervalsIcuConfig.findMany({
    where: and(eq(schema.intervalsIcuConfig.connected, true)),
  })
  let ran = 0
  let failed = 0
  let skipped = 0
  for (const t of targets) {
    try {
      await runSync(t.userId)
      ran++
    } catch (err) {
      if (err instanceof SyncInProgressError) {
        skipped++
        continue
      }
      failed++
      console.error(`[sync] user=${t.userId} failed:`, err)
    }
  }
  return { ran, failed, skipped }
}
