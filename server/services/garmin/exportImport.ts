import { and, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { addDaysIso } from '../../utils/date-tz'
import {
  exportActivityToSummary,
  exportRecordDate,
  mergeExportDay,
  type ExportThresholdChange,
  fitFileHeader,
  FIT_MATCH_TOLERANCE_MS,
} from '~~/shared/garminExport'
import { activityLocalDate, normalizeGarminDay, type GarminDayRaw } from './normalize'
import { recomputeGarminActivities } from './sync'
import { projectGarmin } from './project'
import { runDetection } from '../thresholds/detect'
import { createNote } from '../notes/service'
import { loadAthleteToday } from '../../utils/athlete-tz'

/**
 * Import of Garmin's "Export Your Data" zip (docs/GARMIN_EXPORT_IMPORT_PLAN.md).
 * The browser unzips and uploads only what is needed; these functions write it
 * into the same tables the Personal API sync fills, so load, projection and
 * every reader work unchanged. Everything is idempotent and never overwrites
 * rows that came from the API (richer payloads win).
 */

export const IMPORT_JOB_TYPE = 'garmin_import'
export const MAX_FIT_BYTES = 5 * 1024 * 1024
const STALE_LOCK_MS = 60 * 60 * 1000

const A = schema.garminActivities
type Obj = Record<string, unknown>

/* ───────────────────────── records ───────────────────────── */

export type ImportRecordsResult = { activities: number; skippedActivities: number; days: number }

/** Export activities → garmin_activities (existing rows are left alone). */
export async function importActivities(userId: string, exported: Obj[]): Promise<{ inserted: number; skipped: number }> {
  const rows = []
  let skipped = 0
  for (const e of exported) {
    const summary = exportActivityToSummary(e)
    const date = summary ? activityLocalDate(summary) : null
    if (!summary || !date) {
      skipped++
      continue
    }
    const typeKey = (summary.activityType as { typeKey?: string | null }).typeKey ?? null
    rows.push({
      userId,
      garminActivityId: String(summary.activityId),
      activityDate: date,
      typeKey,
      summary,
      // Legs of a multisport race share the parent's file.
      fitStatus: summary.parentId != null ? 'parent' : 'pending',
      syncedAt: new Date(),
    })
  }
  if (!rows.length) return { inserted: 0, skipped }
  const inserted = await useDb()
    .insert(A)
    .values(rows)
    .onConflictDoNothing({ target: [A.userId, A.garminActivityId] })
    .returning({ id: A.id })
  return { inserted: inserted.length, skipped: skipped + rows.length - inserted.length }
}

export type ExportDay = { date: string; uds?: Obj; sleep?: Obj; health?: Obj }

/** Group UDS, sleep and health-status records by calendar date. */
export function groupWellness(uds: Obj[], sleep: Obj[], health: Obj[] = []): ExportDay[] {
  const byDate = new Map<string, ExportDay>()
  const day = (d: string) => {
    if (!byDate.has(d)) byDate.set(d, { date: d })
    return byDate.get(d)!
  }
  for (const u of uds) {
    const d = exportRecordDate(u)
    if (d) day(d).uds = u
  }
  for (const s of sleep) {
    const d = exportRecordDate(s)
    if (d) day(d).sleep = s
  }
  for (const h of health) {
    const d = exportRecordDate(h)
    if (d) day(d).health = h
  }
  return [...byDate.values()]
}

type ImportedDayRaw = GarminDayRaw & { importedFromExport?: boolean }

/**
 * Export wellness → garmin_daily. Days the Personal API filled are kept as they
 * are; days written by an earlier batch of an import get this batch's parts
 * merged in. Returns the number of days written or updated.
 */
export async function importWellness(userId: string, days: ExportDay[]): Promise<number> {
  if (!days.length) return 0
  const db = useDb()
  const D = schema.garminDaily
  const dates = days.map((d) => d.date).sort()
  const existing = await db
    .select({ entryDate: D.entryDate, raw: D.raw })
    .from(D)
    .where(and(eq(D.userId, userId), gte(D.entryDate, dates[0]!), lte(D.entryDate, dates[dates.length - 1]!)))
  const byDate = new Map(existing.map((r) => [r.entryDate, r.raw as ImportedDayRaw]))

  let written = 0
  const fresh: Array<typeof D.$inferInsert> = []
  for (const d of days) {
    const prev = byDate.get(d.date)
    if (prev && !prev.importedFromExport) continue // the API's day is better
    const raw: GarminDayRaw = mergeExportDay(prev ?? null, d)
    const row = {
      raw: { ...raw, importedFromExport: true } as Obj,
      payload: normalizeGarminDay(d.date, raw) as unknown as Obj,
      syncedAt: new Date(),
    }
    if (prev) {
      await db.update(D).set(row).where(and(eq(D.userId, userId), eq(D.entryDate, d.date)))
      written++
    } else {
      fresh.push({ userId, entryDate: d.date, ...row })
    }
  }
  if (fresh.length) {
    const inserted = await db
      .insert(D)
      .values(fresh)
      .onConflictDoNothing({ target: [D.userId, D.entryDate] })
      .returning({ id: D.id })
    written += inserted.length
  }
  return written
}

/**
 * Garmin's dated threshold changes (from userBioMetrics, reduced in the browser
 * by `exportBiometricsToThresholds`) → athlete_threshold_history, so each old
 * activity's load uses the thresholds Garmin had on its day. Replaces earlier
 * `garmin_export` rows; Settings edits (`metrics`) and intervals stamps stay
 * and win on their own dates. Returns the rows written.
 */
export async function importThresholdHistory(userId: string, changes: ExportThresholdChange[]): Promise<number> {
  const db = useDb()
  const H = schema.athleteThresholdHistory
  await db.delete(H).where(and(eq(H.userId, userId), eq(H.source, 'garmin_export')))
  if (!changes.length) return 0
  await db.insert(H).values(changes.map((c) => ({ userId, effectiveDate: c.date, payload: c.values, source: 'garmin_export' })))
  return changes.length
}

/**
 * Garmin's own HR zone setup (LTHR, max HR per sport) from the export. Same
 * shape the Personal API returns, so the threshold loader reads it as is.
 * Kept only when the account has none yet (a connected API key refreshes it).
 */
export async function importHrZones(userId: string, zones: Obj[]): Promise<boolean> {
  const valid = zones.filter((z) => typeof z.sport === 'string')
  if (!valid.length) return false
  const [cfg] = await useDb().select({ hrZones: schema.garminConfig.hrZones }).from(schema.garminConfig).where(eq(schema.garminConfig.userId, userId)).limit(1)
  if (cfg?.hrZones?.length) return false
  await useDb()
    .insert(schema.garminConfig)
    .values({ userId, hrZones: valid })
    .onConflictDoUpdate({ target: schema.garminConfig.userId, set: { hrZones: valid, updatedAt: new Date() } })
  return true
}

/* ───────────────────────── FIT files ───────────────────────── */

/**
 * Activities still waiting for a file, as start instants, so the browser can
 * upload only the FIT files that belong to something (the zip holds ~10k
 * files, mostly all-day monitoring).
 */
export async function pendingFitStarts(userId: string): Promise<Array<{ id: string; startMs: number }>> {
  const rows = await useDb()
    .select({ id: A.garminActivityId, start: sql<string>`${A.summary}->>'startTimeGMT'` })
    .from(A)
    .where(and(eq(A.userId, userId), eq(A.fitStatus, 'pending'), isNull(A.deletedAt)))
  return rows
    .map((r) => ({ id: r.id, startMs: Date.parse(`${r.start.replace(' ', 'T')}Z`) }))
    .filter((r) => Number.isFinite(r.startMs))
}

export type FitImportResult = { matched: number; unmatched: string[] }

/**
 * Attach uploaded FIT files to activities by start time. A multisport race
 * file goes to the parent (which starts with its first leg); the legs read it.
 */
export async function importFitFiles(userId: string, files: Array<{ name: string; data: Buffer }>): Promise<FitImportResult> {
  const db = useDb()
  const out: FitImportResult = { matched: 0, unmatched: [] }
  for (const f of files) {
    const head = f.data.length <= MAX_FIT_BYTES ? fitFileHeader(f.data) : null
    if (!head || head.timeCreatedMs === null || (head.type !== null && head.type !== 4)) {
      out.unmatched.push(f.name)
      continue
    }
    const day = new Date(head.timeCreatedMs).toISOString().slice(0, 10)
    const candidates = await db
      .select({ id: A.id, gid: A.garminActivityId, summary: A.summary })
      .from(A)
      .where(and(eq(A.userId, userId), isNull(A.deletedAt), gte(A.activityDate, addDaysIso(day, -1)), lte(A.activityDate, addDaysIso(day, 1))))
    let best: { gid: string; diff: number } | null = null
    for (const c of candidates) {
      if (c.summary.parentId != null) continue
      const start = Date.parse(`${String(c.summary.startTimeGMT).replace(' ', 'T')}Z`)
      const diff = Math.abs(start - head.timeCreatedMs)
      if (diff > FIT_MATCH_TOLERANCE_MS) continue
      // Prefer the multisport parent over its first leg, then the closest start.
      const score = diff - (c.summary.isParent === true ? 1 : 0)
      if (!best || score < best.diff) best = { gid: c.gid, diff: score }
    }
    if (!best) {
      out.unmatched.push(f.name)
      continue
    }
    await db
      .insert(schema.garminFitFiles)
      .values({ userId, garminActivityId: best.gid, fit: f.data })
      .onConflictDoUpdate({
        target: [schema.garminFitFiles.userId, schema.garminFitFiles.garminActivityId],
        set: { fit: f.data, fetchedAt: new Date() },
      })
    await db.update(A).set({ fitStatus: 'ok', computed: null }).where(and(eq(A.userId, userId), eq(A.garminActivityId, best.gid)))
    await db.update(A).set({ computed: null }).where(and(eq(A.userId, userId), sql`${A.summary}->>'parentId' = ${best.gid}`))
    out.matched++
  }
  return out
}

/* ───────────────────────── finish (background) ───────────────────────── */

export class GarminImportInProgressError extends Error {
  constructor() {
    super('A Garmin import is already processing for this account.')
    this.name = 'GarminImportInProgressError'
  }
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null
  return e?.code === '23505' || e?.cause?.code === '23505'
}

/** Takes the per-user lock and returns the job; the caller runs `processGarminImport`. */
export async function startGarminImportJob(userId: string) {
  const db = useDb()
  const now = new Date()
  await db
    .update(schema.syncJobs)
    .set({ status: 'failed', finishedAt: now, error: 'Stale lock: import never finished' })
    .where(
      and(
        eq(schema.syncJobs.userId, userId),
        eq(schema.syncJobs.type, IMPORT_JOB_TYPE),
        eq(schema.syncJobs.status, 'running'),
        sql`coalesce(${schema.syncJobs.startedAt}, ${schema.syncJobs.createdAt}) < ${new Date(now.getTime() - STALE_LOCK_MS)}`,
      ),
    )
  try {
    const [job] = await db.insert(schema.syncJobs).values({ userId, type: IMPORT_JOB_TYPE, status: 'running', startedAt: now, stats: { stage: 'load' } }).returning()
    if (!job) throw new Error('Failed to create import job')
    return job
  } catch (err) {
    if (isUniqueViolation(err)) throw new GarminImportInProgressError()
    throw err
  }
}

async function setStage(jobId: number, stats: Obj) {
  await useDb().update(schema.syncJobs).set({ stats }).where(eq(schema.syncJobs.id, jobId))
}

/**
 * Load → duplicates → projection (all in `recomputeGarminActivities`), then
 * threshold detection and a notebook line. Activities without an uploaded
 * file are marked unavailable and counted from their summary alone.
 */
export async function processGarminImport(userId: string, jobId: number) {
  const db = useDb()
  try {
    const noFile = await db
      .update(A)
      .set({ fitStatus: 'unavailable' })
      .where(and(eq(A.userId, userId), eq(A.fitStatus, 'pending')))
      .returning({ id: A.id })
    await setStage(jobId, { stage: 'load', withoutFile: noFile.length })
    const recomputed = await recomputeGarminActivities(userId)
    await setStage(jobId, { stage: 'thresholds', withoutFile: noFile.length, computed: recomputed.computed })
    await runDetection(userId).catch((err) => console.error('[garmin-import] threshold detection failed:', err))
    const projection = await projectGarmin(userId)

    const [range] = await db
      .select({ n: sql<number>`count(*)::int`, first: sql<string | null>`min(${A.activityDate})`, last: sql<string | null>`max(${A.activityDate})` })
      .from(A)
      .where(and(eq(A.userId, userId), isNull(A.deletedAt)))
    const [wellness] = await db
      .select({ n: sql<number>`count(*)::int`, first: sql<string | null>`min(${schema.garminDaily.entryDate})` })
      .from(schema.garminDaily)
      .where(eq(schema.garminDaily.userId, userId))
    const stats = {
      stage: 'done',
      activities: range?.n ?? 0,
      from: range?.first ?? null,
      to: range?.last ?? null,
      wellnessDays: wellness?.n ?? 0,
      withoutFile: noFile.length,
      computed: recomputed.computed,
      duplicates: recomputed.duplicates,
      projection,
    }
    if (range?.first) {
      const today = await loadAthleteToday(userId)
      await createNote(
        userId,
        {
          kind: 'constraint',
          title: `Garmin history imported back to ${range.first}`,
          body: `${range.n} activities (${range.first} to ${range.last}) and ${wellness?.n ?? 0} days of wellness came from the athlete's Garmin export. Older activities have no HRV; ${noFile.length} have no recording file, so their load is estimated from the summary.`,
          effectiveDate: today,
        },
        'import',
        today,
      ).catch(() => null)
    }
    await db.update(schema.syncJobs).set({ status: 'succeeded', finishedAt: new Date(), stats }).where(eq(schema.syncJobs.id, jobId))
  } catch (err) {
    await db
      .update(schema.syncJobs)
      .set({ status: 'failed', finishedAt: new Date(), error: err instanceof Error ? err.message : String(err) })
      .where(eq(schema.syncJobs.id, jobId))
    throw err
  }
}

export async function latestImportJob(userId: string) {
  const [job] = await useDb()
    .select()
    .from(schema.syncJobs)
    .where(and(eq(schema.syncJobs.userId, userId), eq(schema.syncJobs.type, IMPORT_JOB_TYPE)))
    .orderBy(desc(schema.syncJobs.createdAt))
    .limit(1)
  return job ?? null
}
