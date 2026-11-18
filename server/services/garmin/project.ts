import { isDeepStrictEqual } from 'node:util'
import { applyTrackFix, type TrackFix } from '~~/shared/track/fix'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { FIT_SUMMARY_VERSION, isCurrentFitSummary, parseFitSummary, type FitSummary } from '../sync/fitSummary'
import type { GarminDay } from '~~/shared/types/garmin'
import { garminDayToWellness, garminExternalId, normalizeGarminActivity } from './normalize'

/**
 * Garmin-only athletes: project garmin_activities / garmin_daily into the
 * tables every page reads (intervals_icu_workouts / intervals_icu_wellness),
 * tagged `source = 'garmin'`. Readers then need no Garmin branch: they keep
 * going through userLiveWorkouts() and the normalized `Activity` payload.
 *
 * Rules:
 *   - Only when the user has no connected intervals.icu. Connecting intervals
 *     retires the projection (activities tombstoned 'upstream', wellness rows
 *     deleted: they are a cache of garmin_daily) so nothing is counted twice.
 *   - Excluded: device duplicates (`computed.duplicateOf`), multisport parents
 *     (the legs carry the load), Garmin-deleted activities, and activities a
 *     leftover intervals row already covers (intervals' raw external_id is the
 *     Garmin activityId).
 *   - A user delete (deleted_reason 'user') sticks, like intervals sync.
 *   - Idempotent and change-detected: only rows whose payload changed are
 *     written, so running it after every sync is cheap. The FIT summary is
 *     parsed once and cached in fit_summary.
 */

export type ProjectionResult = {
  mode: 'projected' | 'retired'
  activitiesWritten: number
  activitiesTombstoned: number
  wellnessWritten: number
  wellnessDeleted: number
}

const UPSERT_CHUNK = 200
const FIT_BATCH = 20
const NO_FIT: FitSummary = { status: 'unavailable', version: FIT_SUMMARY_VERSION }

const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const withoutSyncedAt = (p: Record<string, unknown> | null | undefined) => {
  if (!p) return null
  const rest = { ...p }
  delete rest.syncedAt
  return rest
}

export async function intervalsIsPrimary(userId: string): Promise<boolean> {
  const db = useDb()
  const cfg = await db.query.intervalsIcuConfig.findFirst({ where: eq(schema.intervalsIcuConfig.userId, userId) })
  return !!(cfg?.connected && cfg.athleteId && cfg.apiKeyEncrypted)
}

/** Hide every projected Garmin row (intervals.icu became the source). */
export async function retireGarminProjection(userId: string): Promise<Pick<ProjectionResult, 'activitiesTombstoned' | 'wellnessDeleted'>> {
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  const H = schema.intervalsIcuWellness
  const gone = await db
    .update(W)
    .set({ deletedAt: new Date(), deletedReason: 'upstream' })
    .where(and(eq(W.userId, userId), eq(W.source, 'garmin'), isNull(W.deletedAt)))
    .returning({ id: W.id })
  const del = await db
    .delete(H)
    .where(and(eq(H.userId, userId), eq(H.source, 'garmin')))
    .returning({ id: H.id })
  return { activitiesTombstoned: gone.length, wellnessDeleted: del.length }
}

export async function projectGarmin(userId: string): Promise<ProjectionResult> {
  if (await intervalsIsPrimary(userId)) {
    return { mode: 'retired', activitiesWritten: 0, wellnessWritten: 0, ...(await retireGarminProjection(userId)) }
  }
  const a = await projectActivities(userId)
  const w = await projectWellness(userId)
  return { mode: 'projected', ...a, ...w }
}

/* ───────────────────────── activities ───────────────────────── */

async function projectActivities(userId: string) {
  const db = useDb()
  const A = schema.garminActivities
  const W = schema.intervalsIcuWorkouts

  const [garmin, existing, intervalsIds] = await Promise.all([
    db
      .select({ gid: A.garminActivityId, summary: A.summary, computed: A.computed, fitStatus: A.fitStatus, deletedAt: A.deletedAt, syncedAt: A.syncedAt })
      .from(A)
      .where(eq(A.userId, userId)),
    db
      .select({ externalId: W.externalId, payload: W.payload, fitSummary: W.fitSummary, trackFix: W.trackFix, deletedAt: W.deletedAt, deletedReason: W.deletedReason })
      .from(W)
      .where(and(eq(W.userId, userId), eq(W.source, 'garmin'))),
    db
      .select({ gid: sql<string | null>`${W.raw}->>'external_id'` })
      .from(W)
      .where(and(eq(W.userId, userId), eq(W.source, 'intervals'), isNull(W.deletedAt))),
  ])
  const have = new Map(existing.map((e) => [e.externalId, e]))
  const coveredByIntervals = new Set(intervalsIds.map((r) => r.gid).filter((g): g is string => !!g))
  const byGid = new Map(garmin.map((g) => [g.gid, g]))

  const keep: typeof garmin = []
  const drop = new Set<string>()
  for (const g of garmin) {
    const c = (g.computed ?? {}) as { duplicateOf?: string }
    const parentId = g.summary.parentId != null ? String(g.summary.parentId) : null
    const excluded =
      !!g.deletedAt ||
      g.summary.isParent === true ||
      !!c.duplicateOf ||
      coveredByIntervals.has(g.gid) ||
      (parentId !== null && coveredByIntervals.has(parentId))
    if (excluded) drop.add(garminExternalId(g.gid))
    else keep.push(g)
  }
  // Projected rows whose Garmin activity is gone entirely.
  for (const e of existing) if (!byGid.has(e.externalId.slice(1))) drop.add(e.externalId)

  // FIT summaries: cached on the projected row; parse standalone files once.
  // Multisport legs (fitStatus 'parent') hold the whole race file, so their
  // totals would be wrong: they use the Garmin summary only.
  const fitFor = new Map<string, FitSummary | null>()
  const toParse: string[] = []
  for (const g of keep) {
    const cached = have.get(garminExternalId(g.gid))?.fitSummary as FitSummary | null | undefined
    if (cached && isCurrentFitSummary(cached)) fitFor.set(g.gid, cached)
    else if (g.fitStatus === 'ok') toParse.push(g.gid)
    else fitFor.set(g.gid, g.fitStatus === 'unavailable' || g.fitStatus === 'parent' ? NO_FIT : null)
  }
  for (let i = 0; i < toParse.length; i += FIT_BATCH) {
    const ids = toParse.slice(i, i + FIT_BATCH)
    const files = await db
      .select({ gid: schema.garminFitFiles.garminActivityId, fit: schema.garminFitFiles.fit })
      .from(schema.garminFitFiles)
      .where(and(eq(schema.garminFitFiles.userId, userId), inArray(schema.garminFitFiles.garminActivityId, ids)))
    const byId = new Map(files.map((f) => [f.gid, f.fit]))
    for (const gid of ids) {
      const fit = byId.get(gid)
      // Missing file: retry next run. Unparseable: remember, don't retry.
      fitFor.set(gid, fit ? await parseFitSummary(fit).catch(() => NO_FIT) : null)
    }
  }

  const rows = []
  for (const g of keep) {
    const eid = garminExternalId(g.gid)
    const fitSummary = fitFor.get(g.gid) ?? null
    const parentId = g.summary.parentId != null ? String(g.summary.parentId) : null
    const prev = have.get(eid)
    // A stored track correction stays on through every re-projection.
    const activity = plain(
      applyTrackFix(
        normalizeGarminActivity(g.summary, g.computed, fitSummary, {
          parent: parentId ? (byGid.get(parentId)?.summary ?? null) : null,
          syncedAtIso: g.syncedAt.toISOString(),
        }),
        (prev?.trackFix as unknown as TrackFix | null) ?? null,
      ),
    )
    const unchanged =
      prev &&
      prev.deletedReason !== 'upstream' &&
      isDeepStrictEqual(withoutSyncedAt(prev.payload), withoutSyncedAt(activity as unknown as Record<string, unknown>)) &&
      isDeepStrictEqual(prev.fitSummary ?? null, fitSummary ? plain(fitSummary) : null)
    if (unchanged) continue
    rows.push({
      userId,
      externalId: eid,
      source: 'garmin' as const,
      workoutDate: activity.date || null,
      sportType: activity.sport,
      payload: activity as unknown as Record<string, unknown>,
      raw: null,
      fitSummary: fitSummary as Record<string, unknown> | null,
      syncedAt: g.syncedAt,
    })
  }
  for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
    await db
      .insert(W)
      .values(rows.slice(i, i + UPSERT_CHUNK))
      .onConflictDoUpdate({
        target: [W.userId, W.externalId],
        set: {
          workoutDate: sql`excluded.workout_date`,
          sportType: sql`excluded.sport_type`,
          payload: sql`excluded.payload`,
          fitSummary: sql`coalesce(excluded.fit_summary, ${W.fitSummary})`,
          syncedAt: sql`excluded.synced_at`,
          deletedAt: sql`case when ${W.deletedReason} = 'upstream' then null else ${W.deletedAt} end`,
          deletedReason: sql`case when ${W.deletedReason} = 'upstream' then null else ${W.deletedReason} end`,
        },
        // Never take over an intervals row that happens to share the id.
        setWhere: eq(W.source, 'garmin'),
      })
  }

  let tombstoned = 0
  const dropIds = [...drop].filter((id) => {
    const e = have.get(id)
    return e && !e.deletedAt
  })
  if (dropIds.length) {
    const gone = await db
      .update(W)
      .set({ deletedAt: new Date(), deletedReason: 'upstream' })
      .where(and(eq(W.userId, userId), eq(W.source, 'garmin'), inArray(W.externalId, dropIds), isNull(W.deletedAt)))
      .returning({ id: W.id })
    tombstoned = gone.length
  }
  return { activitiesWritten: rows.length, activitiesTombstoned: tombstoned }
}

/* ───────────────────────── wellness ───────────────────────── */

async function projectWellness(userId: string) {
  const db = useDb()
  const D = schema.garminDaily
  const H = schema.intervalsIcuWellness
  const [days, existing] = await Promise.all([
    db.select({ date: D.entryDate, payload: D.payload, syncedAt: D.syncedAt }).from(D).where(eq(D.userId, userId)),
    db.select({ date: H.entryDate, source: H.source, payload: H.payload }).from(H).where(eq(H.userId, userId)),
  ])
  const have = new Map(existing.map((e) => [String(e.date), e]))
  const rows = []
  for (const d of days) {
    const date = String(d.date)
    const prev = have.get(date)
    // A day intervals.icu already filled (left over from a disconnected account) wins.
    if (prev && prev.source !== 'garmin') continue
    const entry = plain(garminDayToWellness(d.payload as unknown as GarminDay, d.syncedAt.toISOString()))
    if (prev && isDeepStrictEqual(withoutSyncedAt(prev.payload), withoutSyncedAt(entry as unknown as Record<string, unknown>))) continue
    rows.push({ userId, entryDate: date, source: 'garmin' as const, payload: entry as unknown as Record<string, unknown>, raw: null, syncedAt: d.syncedAt })
  }
  for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
    await db
      .insert(H)
      .values(rows.slice(i, i + UPSERT_CHUNK))
      .onConflictDoUpdate({
        target: [H.userId, H.entryDate],
        set: { payload: sql`excluded.payload`, syncedAt: sql`excluded.synced_at` },
        setWhere: eq(H.source, 'garmin'),
      })
  }
  return { wellnessWritten: rows.length, wellnessDeleted: 0 }
}
