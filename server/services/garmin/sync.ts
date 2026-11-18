import { and, eq, gte, inArray, isNull, lt, lte, notInArray, or, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { decryptSecret, encryptSecret } from '../../utils/crypto'
import { addDaysIso, localTodayIso } from '../../utils/date-tz'
import { computeLoad, LOAD_ENGINE_VERSION, type ComputedLoad } from '~~/shared/load'
import {
  downloadActivityFile,
  garminDailySummaries,
  garminHrv,
  garminHrZones,
  garminSleep,
  garminWeight,
  GarminApiError,
  listActivities,
  testGarminKey,
  type GarminActivitySummary,
} from './client'
import { activityLoadFields, activityLocalDate, loadSport, normalizeGarminDay, type GarminDayRaw } from './normalize'
import { activityStreams, parseFitStreams, withMovingMask, type FitStreams } from './streams'
import { findDuplicates, type DedupeCandidate } from './dedupe'
import { activityBests, BESTS_VERSION, type GarminBests } from './bests'
import { loadThresholdTimeline, thresholdsAt, type ThresholdTimeline } from '../load/thresholds'
import { projectGarmin, type ProjectionResult } from './project'
import { afterActivitySync } from '../debrief/run'
import { analyseNewRuns } from '../track/analyse'

/**
 * Garmin Connect sync for one user (Personal API, pull):
 *   1. Per-user lock (sync_jobs type 'garmin').
 *   2. Daily wellness in ≤28-day chunks: summaries v2, sleep, HRV, weight.
 *   3. Activity list for the window → garmin_activities (raw summary kept).
 *   4. Original FIT files for activities that lack one (capped per run).
 *   5. Training load (shared/load) with the thresholds in force on each date.
 *   6. Garmin-only athletes: project into intervals_icu_workouts / _wellness
 *      (source 'garmin') so every page reads them (./project.ts).
 *
 * Incremental runs cover lastSync − 3 days (min 7). `fromDate` backfills
 * history; Garmin returns everything the account has (Laszlo: back to 2024-10).
 */

export type GarminSyncOptions = {
  /** Backfill from this date (YYYY-MM-DD). */
  fromDate?: string
  /** Max FIT downloads this run. Default 40; backfills pass a large number. */
  maxFitDownloads?: number
  /** Recompute load for every activity in the window, not just new/stale ones. */
  recomputeAll?: boolean
  log?: (msg: string) => void
}

export type GarminSyncResult = {
  jobId: number
  from: string
  to: string
  days: number
  activities: number
  fitDownloaded: number
  loadsComputed: number
  duplicates: number
  tombstoned: number
  projection: ProjectionResult
}

export class GarminSyncInProgressError extends Error {
  constructor() {
    super('A Garmin sync is already running for this account.')
    this.name = 'GarminSyncInProgressError'
  }
}

const JOB_TYPE = 'garmin'
const STALE_LOCK_MS = 60 * 60 * 1000
const DAILY_CHUNK_DAYS = 28
const ACTIVITY_CHUNK_DAYS = 90
const INCREMENTAL_OVERLAP_DAYS = 3
const MIN_INCREMENTAL_DAYS = 7
const DEFAULT_FIT_DOWNLOADS = 40
/** Pause between FIT downloads so a backfill stays polite. */
const FIT_DOWNLOAD_GAP_MS = 250

/* ───────────────────────── connect ───────────────────────── */

export async function connectGarminPersonal(userId: string, apiKey: string, keyExpiresAt?: Date | null) {
  const { timezone } = await testGarminKey(apiKey)
  const db = useDb()
  const values = {
    mode: 'personal' as const,
    apiKeyEncrypted: encryptSecret(apiKey),
    keyExpiresAt: keyExpiresAt ?? null,
    connected: true,
    timezone,
    syncStatus: 'connected',
    syncError: null,
    updatedAt: new Date(),
  }
  await db
    .insert(schema.garminConfig)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: schema.garminConfig.userId, set: values })
  return { timezone }
}

/* ───────────────────────── lock ───────────────────────── */

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null
  return e?.code === '23505' || e?.cause?.code === '23505'
}

async function acquireJob(userId: string, now: Date) {
  const db = useDb()
  await db
    .update(schema.syncJobs)
    .set({ status: 'failed', finishedAt: now, error: 'Stale lock: Garmin sync never finished' })
    .where(
      and(
        eq(schema.syncJobs.userId, userId),
        eq(schema.syncJobs.type, JOB_TYPE),
        eq(schema.syncJobs.status, 'running'),
        lt(sql`coalesce(${schema.syncJobs.startedAt}, ${schema.syncJobs.createdAt})`, new Date(now.getTime() - STALE_LOCK_MS)),
      ),
    )
  try {
    const [job] = await db.insert(schema.syncJobs).values({ userId, type: JOB_TYPE, status: 'running', startedAt: now }).returning()
    if (!job) throw new Error('Failed to create Garmin sync job')
    return job
  } catch (err) {
    if (isUniqueViolation(err)) throw new GarminSyncInProgressError()
    throw err
  }
}

/* ───────────────────────── daily ───────────────────────── */

function chunks(from: string, to: string, size: number): Array<[string, string]> {
  const out: Array<[string, string]> = []
  let end = to
  while (end >= from) {
    const start = addDaysIso(end, -(size - 1)) < from ? from : addDaysIso(end, -(size - 1))
    out.push([start, end])
    end = addDaysIso(start, -1)
  }
  return out
}

async function syncDaily(userId: string, apiKey: string, from: string, to: string): Promise<number> {
  const db = useDb()
  let days = 0
  for (const [a, b] of chunks(from, to, DAILY_CHUNK_DAYS)) {
    const [summ, sleep, hrv, weight] = await Promise.all([
      garminDailySummaries(apiKey, a, b),
      garminSleep(apiKey, a, b),
      garminHrv(apiKey, a, b),
      garminWeight(apiKey, a, b).catch(() => null),
    ])
    const byDate = new Map<string, GarminDayRaw>()
    const at = (d: unknown) => {
      const key = typeof d === 'string' ? d.slice(0, 10) : null
      if (!key || key < a || key > b) return null
      if (!byDate.has(key)) byDate.set(key, {})
      return byDate.get(key)!
    }
    for (const s of summ?.data ?? []) {
      const r = at(s.calendarDate)
      if (r) r.summary = s
    }
    for (const s of sleep ?? []) {
      const r = at(s.calendarDate)
      if (r) r.sleep = s
    }
    for (const h of hrv?.hrvSummaries ?? []) {
      const r = at(h.calendarDate)
      if (r) r.hrv = h
    }
    for (const w of weight?.dailyWeightSummaries ?? []) {
      const r = at(w.summaryDate ?? w.calendarDate)
      if (r) r.weight = (w.latestWeight as Record<string, unknown> | undefined) ?? w
    }
    const rows = [...byDate.entries()].map(([date, raw]) => ({
      userId,
      entryDate: date,
      raw: raw as Record<string, unknown>,
      payload: normalizeGarminDay(date, raw) as unknown as Record<string, unknown>,
      syncedAt: new Date(),
    }))
    if (rows.length) {
      await db
        .insert(schema.garminDaily)
        .values(rows)
        .onConflictDoUpdate({
          target: [schema.garminDaily.userId, schema.garminDaily.entryDate],
          set: { raw: sql`excluded.raw`, payload: sql`excluded.payload`, syncedAt: sql`excluded.synced_at` },
        })
    }
    days += rows.length
  }
  return days
}

/* ───────────────────────── activities ───────────────────────── */

async function syncActivityList(userId: string, apiKey: string, from: string, to: string) {
  const db = useDb()
  const A = schema.garminActivities
  let total = 0
  let tombstoned = 0
  for (const [a, b] of chunks(from, to, ACTIVITY_CHUNK_DAYS)) {
    const list = await listActivities(apiKey, a, b)
    const rows = list
      .map((s: GarminActivitySummary) => ({ s, date: activityLocalDate(s) }))
      .filter((x): x is { s: GarminActivitySummary; date: string } => !!x.date)
      .map(({ s, date }) => ({
        userId,
        garminActivityId: String(s.activityId),
        activityDate: date,
        typeKey: s.activityType?.typeKey ?? null,
        summary: s as Record<string, unknown>,
        syncedAt: new Date(),
      }))
    if (rows.length) {
      await db
        .insert(A)
        .values(rows)
        .onConflictDoUpdate({
          target: [A.userId, A.garminActivityId],
          set: {
            activityDate: sql`excluded.activity_date`,
            typeKey: sql`excluded.type_key`,
            summary: sql`excluded.summary`,
            syncedAt: sql`excluded.synced_at`,
            deletedAt: sql`null`,
          },
        })
    }
    total += rows.length
    // Deleted on Garmin: tombstone rows in this window Garmin no longer lists.
    // An empty list is not trusted (could be an upstream hiccup).
    if (!rows.length) continue
    const ids = rows.map((r) => r.garminActivityId)
    const gone = await db
      .update(A)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(A.userId, userId),
          gte(A.activityDate, a),
          lte(A.activityDate, b),
          isNull(A.deletedAt),
          notInArray(A.garminActivityId, ids),
        ),
      )
      .returning({ id: A.id })
    tombstoned += gone.length
  }
  return { total, tombstoned }
}

async function downloadMissingFits(userId: string, apiKey: string, max: number, log?: (m: string) => void): Promise<number> {
  const db = useDb()
  const A = schema.garminActivities
  // Multisport legs share the race file; it is downloaded once, for the parent.
  await db
    .update(A)
    .set({ fitStatus: 'parent' })
    .where(and(eq(A.userId, userId), eq(A.fitStatus, 'pending'), sql`${A.summary}->>'parentId' is not null`))
  const pending = await db
    .select({ id: A.id, gid: A.garminActivityId })
    .from(A)
    .where(and(eq(A.userId, userId), eq(A.fitStatus, 'pending'), isNull(A.deletedAt)))
    .orderBy(sql`${A.activityDate} desc`)
    .limit(max)
  let n = 0
  for (const p of pending) {
    try {
      const fit = await downloadActivityFile(apiKey, p.gid)
      if (fit) {
        await db
          .insert(schema.garminFitFiles)
          .values({ userId, garminActivityId: p.gid, fit })
          .onConflictDoUpdate({
            target: [schema.garminFitFiles.userId, schema.garminFitFiles.garminActivityId],
            set: { fit, fetchedAt: new Date() },
          })
      }
      // Force a load recompute now that streams exist (legs of a race included).
      await db.update(A).set({ fitStatus: fit ? 'ok' : 'unavailable', computed: null }).where(eq(A.id, p.id))
      await db
        .update(A)
        .set({ computed: null })
        .where(and(eq(A.userId, userId), sql`${A.summary}->>'parentId' = ${p.gid}`))
      n++
      if (log && n % 25 === 0) log(`  FIT ${n}/${pending.length}`)
    } catch (err) {
      if (err instanceof GarminApiError && err.status === 429) {
        log?.('  FIT downloads rate-limited; continuing next run')
        break
      }
      await db.update(A).set({ fitStatus: 'error' }).where(eq(A.id, p.id))
    }
    await new Promise((r) => setTimeout(r, FIT_DOWNLOAD_GAP_MS))
  }
  return n
}

/* ───────────────────────── load ───────────────────────── */

/** Engine output stored on garmin_activities.computed (+ best efforts, ./bests.ts). */
export type GarminComputed = ComputedLoad & {
  sport: string
  streams: boolean
  skipped?: string
  duplicateOf?: string
  bests?: GarminBests
}

export async function computeActivityLoad(
  row: { summary: Record<string, unknown>; activityDate: string; typeKey: string | null; fit: Buffer | null },
  timeline: ThresholdTimeline,
): Promise<GarminComputed> {
  const sport = loadSport(row.typeKey)
  const f = activityLoadFields(row.summary)
  const thresholds = thresholdsAt(timeline, row.activityDate, sport)
  if (f.isParent) {
    // Multisport parent: legs are separate activities and carry the load.
    return { version: LOAD_ENGINE_VERSION, load: null, loadType: null, intensity: null, variants: {}, thresholds, sport, streams: false, skipped: 'multisport parent', bests: activityBests(null, sport) }
  }
  let streams: FitStreams | null = null
  if (row.fit) {
    try {
      // A multisport leg carries the whole race file: keep only its own window.
      streams = activityStreams(await parseFitStreams(row.fit), row.summary)
      if (streams) streams = withMovingMask(streams, row.typeKey)
    } catch {
      streams = null
    }
  }
  const result = computeLoad({
    sport,
    movingSec: f.movingSec,
    distanceM: f.distanceM,
    normalizedPowerW: f.normalizedPowerW,
    gradeAdjustedSpeedMs: f.gradeAdjustedSpeedMs,
    avgSpeedMs: f.avgSpeedMs,
    streams,
    thresholds,
  })
  return { ...result, sport, streams: !!streams, bests: activityBests(streams, sport) }
}

async function computeLoads(userId: string, from: string, to: string, all: boolean, log?: (m: string) => void): Promise<number> {
  const db = useDb()
  const A = schema.garminActivities
  const timeline = await loadThresholdTimeline(userId)
  const stale = or(
    isNull(A.computed),
    sql`coalesce((${A.computed}->>'version')::int, 0) < ${LOAD_ENGINE_VERSION}`,
    sql`coalesce((${A.computed}->'bests'->>'v')::int, 0) < ${BESTS_VERSION}`,
  )
  const rows = await db
    .select({ id: A.id, gid: A.garminActivityId, summary: A.summary, activityDate: A.activityDate, typeKey: A.typeKey })
    .from(A)
    .where(and(eq(A.userId, userId), isNull(A.deletedAt), all ? and(gte(A.activityDate, from), lte(A.activityDate, to)) : stale))
  let n = 0
  for (const batch of Array.from({ length: Math.ceil(rows.length / 50) }, (_, i) => rows.slice(i * 50, i * 50 + 50))) {
    const fileId = (r: (typeof batch)[number]) => (r.summary.parentId != null ? String(r.summary.parentId) : r.gid)
    const fits = await db
      .select({ gid: schema.garminFitFiles.garminActivityId, fit: schema.garminFitFiles.fit })
      .from(schema.garminFitFiles)
      .where(and(eq(schema.garminFitFiles.userId, userId), inArray(schema.garminFitFiles.garminActivityId, [...new Set(batch.map(fileId))])))
    const fitBy = new Map(fits.map((f) => [f.gid, f.fit]))
    for (const r of batch) {
      const computed = await computeActivityLoad(
        { summary: r.summary, activityDate: String(r.activityDate), typeKey: r.typeKey, fit: fitBy.get(fileId(r)) ?? null },
        timeline,
      )
      await db.update(A).set({ computed: computed as unknown as Record<string, unknown> }).where(eq(A.id, r.id))
      n++
    }
    if (log && rows.length > 100) log(`  load ${n}/${rows.length}`)
  }
  return n
}

/**
 * Mark device duplicates in [from, to] (± a day for sessions over midnight):
 * the copy keeps its computed variants but its counted `load` becomes null
 * and `duplicateOf` names the keeper. Re-evaluated every sync, so a deletion
 * on Garmin brings the other copy back.
 */
async function markDuplicates(userId: string, from: string, to: string): Promise<number> {
  const db = useDb()
  const A = schema.garminActivities
  const rows = await db
    .select({ id: A.id, gid: A.garminActivityId, summary: A.summary, computed: A.computed, fitStatus: A.fitStatus })
    .from(A)
    .where(and(eq(A.userId, userId), isNull(A.deletedAt), gte(A.activityDate, addDaysIso(from, -1)), lte(A.activityDate, addDaysIso(to, 1))))
  const candidates: DedupeCandidate[] = []
  for (const r of rows) {
    const c = r.computed as GarminComputed | null
    if (!c || c.skipped === 'multisport parent') continue
    const f = activityLoadFields(r.summary)
    const startMs = Date.parse(`${String(r.summary.startTimeGMT).replace(' ', 'T')}Z`)
    candidates.push({
      gid: r.gid,
      sport: c.sport,
      startMs,
      endMs: startMs + (f.elapsedSec ?? f.movingSec) * 1000,
      movingSec: f.movingSec,
      hasPower: !!c.variants?.power,
      hasFile: r.fitStatus === 'ok' || r.fitStatus === 'parent',
      isLeg: r.summary.parentId != null,
    })
  }
  const dupOf = findDuplicates(candidates)
  let marked = 0
  for (const r of rows) {
    const c = r.computed as GarminComputed | null
    if (!c || c.skipped === 'multisport parent') continue
    const keeper = dupOf.get(r.gid)
    if (keeper && c.duplicateOf !== keeper) {
      await db.update(A).set({ computed: { ...c, load: null, duplicateOf: keeper, skipped: 'duplicate' } }).where(eq(A.id, r.id))
      marked++
    } else if (!keeper && c.duplicateOf) {
      // The other copy is gone: count this one again.
      await db.update(A).set({ computed: null }).where(eq(A.id, r.id))
    }
  }
  return marked
}

/* ───────────────────────── orchestration ───────────────────────── */

export async function syncGarminUser(userId: string, options: GarminSyncOptions = {}): Promise<GarminSyncResult> {
  const db = useDb()
  const [config] = await db.select().from(schema.garminConfig).where(eq(schema.garminConfig.userId, userId)).limit(1)
  if (!config?.connected || !config.apiKeyEncrypted) throw new Error('Garmin is not connected for this user.')
  const apiKey = decryptSecret(config.apiKeyEncrypted)
  const now = new Date()
  const job = await acquireJob(userId, now)
  const log = options.log
  try {
    const to = localTodayIso(config.timezone)
    let from: string
    if (options.fromDate) from = options.fromDate
    else if (config.lastSync) {
      from = addDaysIso(config.lastSync.toISOString().slice(0, 10), -INCREMENTAL_OVERLAP_DAYS)
      if (from > addDaysIso(to, -MIN_INCREMENTAL_DAYS)) from = addDaysIso(to, -MIN_INCREMENTAL_DAYS)
    } else from = addDaysIso(to, -90)

    const zones = await garminHrZones(apiKey).catch(() => null)
    if (zones) await db.update(schema.garminConfig).set({ hrZones: zones }).where(eq(schema.garminConfig.userId, userId))

    log?.(`daily ${from}..${to}`)
    const days = await syncDaily(userId, apiKey, from, to)
    log?.(`activities ${from}..${to}`)
    const { total, tombstoned } = await syncActivityList(userId, apiKey, from, to)
    log?.(`FIT files`)
    const fitDownloaded = await downloadMissingFits(userId, apiKey, options.maxFitDownloads ?? DEFAULT_FIT_DOWNLOADS, log)
    log?.(`training load`)
    let loadsComputed = await computeLoads(userId, from, to, !!options.recomputeAll, log)
    const duplicates = await markDuplicates(userId, from, to)
    // Copies whose keeper disappeared were reset above; give them their load back.
    loadsComputed += await computeLoads(userId, from, to, false)
    log?.(`projection`)
    const projection = await projectGarmin(userId)

    const backfilledFrom = config.backfilledFrom && String(config.backfilledFrom) < from ? config.backfilledFrom : from
    await db
      .update(schema.garminConfig)
      .set({ lastSync: now, syncStatus: 'ok', syncError: null, backfilledFrom, updatedAt: new Date() })
      .where(eq(schema.garminConfig.userId, userId))
    const result = { jobId: job.id, from, to, days, activities: total, fitDownloaded, loadsComputed, duplicates, tombstoned, projection }
    await db
      .update(schema.syncJobs)
      .set({ status: 'succeeded', finishedAt: new Date(), stats: result })
      .where(eq(schema.syncJobs.id, job.id))
    // Garmin-only athletes: their new activities are app rows now; debrief them.
    if (projection.mode !== 'retired') {
      void analyseNewRuns(userId)
        .catch((err) => console.error('[garmin-sync] track correction failed:', err))
        .finally(() => afterActivitySync(userId))
    }
    return result
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const keyDead = err instanceof GarminApiError && (err.status === 401 || err.status === 403)
    await db
      .update(schema.syncJobs)
      .set({ status: 'failed', finishedAt: new Date(), error: message })
      .where(eq(schema.syncJobs.id, job.id))
    await db
      .update(schema.garminConfig)
      .set({ syncStatus: keyDead ? 'key_invalid' : 'error', syncError: message, updatedAt: new Date() })
      .where(eq(schema.garminConfig.userId, userId))
    throw err
  }
}

/**
 * Recompute load + best efforts for every stored activity without calling
 * Garmin (after an engine change, or to backfill `bests`), then re-mark
 * device duplicates and re-project.
 */
export async function recomputeGarminActivities(userId: string, log?: (m: string) => void) {
  const from = '2000-01-01'
  const to = '2100-01-01'
  let computed = await computeLoads(userId, from, to, true, log)
  const duplicates = await markDuplicates(userId, from, to)
  computed += await computeLoads(userId, from, to, false)
  const projection = await projectGarmin(userId)
  return { computed, duplicates, projection }
}

/** Cron entry: every connected Garmin user, errors isolated per user. */
export async function runScheduledGarminSyncs() {
  const db = useDb()
  const users = await db
    .select({ userId: schema.garminConfig.userId })
    .from(schema.garminConfig)
    .where(eq(schema.garminConfig.connected, true))
  let ok = 0
  let failed = 0
  for (const u of users) {
    try {
      await syncGarminUser(u.userId)
      ok++
    } catch (err) {
      if (!(err instanceof GarminSyncInProgressError)) {
        failed++
        console.error(`[garmin] sync failed for ${u.userId}:`, err instanceof Error ? err.message : err)
      }
    }
  }
  return { users: users.length, ok, failed }
}
