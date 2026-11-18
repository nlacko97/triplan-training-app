import { and, asc, desc, eq, gte, inArray, lte, ne } from 'drizzle-orm'
import { getWorkoutSettings } from '../workouts/settings'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { mergePlanSessions } from '../../utils/plan-merge'
import { loadFitnessSeries } from '../insights/fitness'
import { userToday } from '../technique/load'
import { loadCredentials, loadDurabilityCache } from '../durability/store'
import { getActivityStreams, IntervalsIcuApiError, type IntervalsIcuCredentials } from '../sync/intervalsIcu'
import { listNotes } from '../notes/service'
import { fetchRawIntervals, parseIntervalLaps } from '../replay/routes'
import { correctFitSummary, correctReplayLaps } from '../track/apply'
import type { TrackFix } from '~~/shared/track/fix'
import { buildCoachContext } from '../coach/context'
import { loadGarminStreamFields } from '../garmin/activityStreams'
import { loadAiDataPolicy } from '../consent/garminAi'
import type { PlanSlice } from '../coach/types'
import type { Activity } from '../sync/normalize'
import type { FitSummary } from '../sync/fitSummary'
import type { GarminDay } from '~~/shared/types/garmin'
import type { ActivityFeedback, ActivityRecord, CoachData, MetricsPayload, PlanWindow } from './types'

/**
 * The DB-backed `CoachData` for one athlete. Every query below filters on the
 * `userId` captured here; tools get this object and nothing else, so tool
 * calls are user-scoped by construction.
 */

type WorkoutRow = {
  externalId: string
  payload: Record<string, unknown>
  fitSummary: Record<string, unknown> | null
  trackFix: Record<string, unknown> | null
  raw: Record<string, unknown> | null
}

function toRecord(r: WorkoutRow): ActivityRecord {
  const summary = r.raw?.interval_summary
  return {
    externalId: r.externalId,
    activity: r.payload as unknown as Activity,
    // Track runs: lap distances from laps counted on the oval (services/track).
    fit: correctFitSummary((r.fitSummary as unknown as FitSummary | null) ?? null, r.trackFix as unknown as TrackFix | null),
    intervalSummary: Array.isArray(summary) ? summary.filter((s): s is string => typeof s === 'string') : null,
  }
}

export type CoachDataOptions = {
  today?: string
  /**
   * 'auto' (default): drop Garmin-sourced rows unless the athlete allowed AI to
   * read Garmin data (shared/consent.ts, Garmin agreement §15.10). Everything an
   * AI reads goes through here, so this is the one place that enforces it.
   * 'include': every row, for output only the athlete sees (debrief facts).
   */
  garmin?: 'auto' | 'include'
}

export async function createCoachData(userId: string, opts: CoachDataOptions = {}): Promise<CoachData> {
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  const Wl = schema.intervalsIcuWellness
  const [today, garminOk] = await Promise.all([
    opts.today ?? userToday(userId),
    opts.garmin === 'include' ? true : loadAiDataPolicy(userId).then((p) => p.useGarminData),
  ])
  /** Extra filter on workout queries when Garmin rows are off-limits. */
  const sourceFilter = garminOk ? [] : [ne(W.source, 'garmin')]
  const workoutCols = { externalId: W.externalId, payload: W.payload, fitSummary: W.fitSummary, trackFix: W.trackFix, raw: W.raw }
  let creds: IntervalsIcuCredentials | null | undefined
  let slice: Promise<PlanSlice | null> | undefined

  return {
    userId,
    today,
    garminExcluded: !garminOk,

    async listActivities({ from, to, sport }) {
      const where = [userLiveWorkouts(userId), gte(W.workoutDate, from), lte(W.workoutDate, to), ...sourceFilter]
      if (sport) where.push(eq(W.sportType, sport))
      const rows = await db
        .select(workoutCols)
        .from(W)
        .where(and(...where))
        .orderBy(asc(W.workoutDate))
      return rows.map(toRecord)
    },

    async getActivity(externalId) {
      const [row] = await db
        .select(workoutCols)
        .from(W)
        .where(and(userLiveWorkouts(userId), eq(W.externalId, externalId), ...sourceFilter))
        .limit(1)
      return row ? toRecord(row) : null
    },

    async getStreams(externalId, types) {
      // Only activities this athlete owns: never fetch an arbitrary id upstream.
      const [own] = await db
        .select({ source: W.source })
        .from(W)
        .where(and(userLiveWorkouts(userId), eq(W.externalId, externalId)))
        .limit(1)
      if (!own) return null
      // Garmin direct: the stored FIT file is the stream source (only with AI consent).
      if (own.source === 'garmin') return garminOk ? loadGarminStreamFields(userId, externalId, types) : null
      if (creds === undefined) creds = await loadCredentials(db, userId)
      if (!creds) return null
      try {
        const raw = await getActivityStreams(creds, externalId)
        if (!types?.length || !Array.isArray(raw)) return raw
        return (raw as { type?: string }[]).filter((s) => s.type && types.includes(s.type))
      } catch (err) {
        if (err instanceof IntervalsIcuApiError && (err.status === 404 || err.status === 422)) return null
        throw err
      }
    },

    async listWellness(from, to) {
      const where = [eq(Wl.userId, userId), gte(Wl.entryDate, from), lte(Wl.entryDate, to)]
      if (!garminOk) where.push(ne(Wl.source, 'garmin'))
      const rows = await db
        .select({ date: Wl.entryDate, payload: Wl.payload })
        .from(Wl)
        .where(and(...where))
        .orderBy(asc(Wl.entryDate))
      return rows.map((r) => ({ date: String(r.date), payload: r.payload }))
    },

    async listGarminDays(from, to) {
      if (!garminOk) return []
      const G = schema.garminDaily
      const rows = await db
        .select({ payload: G.payload })
        .from(G)
        .where(and(eq(G.userId, userId), gte(G.entryDate, from), lte(G.entryDate, to)))
        .orderBy(asc(G.entryDate))
      return rows.map((r) => r.payload as unknown as GarminDay)
    },

    async getMetrics() {
      const row = await db.query.athleteMetrics.findFirst({ where: eq(schema.athleteMetrics.userId, userId) })
      return (row?.payload ?? {}) as MetricsPayload
    },

    async listThresholdHistory() {
      const H = schema.athleteThresholdHistory
      const rows = await db
        .select()
        .from(H)
        .where(eq(H.userId, userId))
        .orderBy(asc(H.effectiveDate), asc(H.id))
      return rows.map((r) => ({ effectiveDate: String(r.effectiveDate), source: r.source, payload: r.payload }))
    },

    async listPendingThresholdSuggestions() {
      const T = schema.thresholdSuggestions
      const rows = await db
        .select()
        .from(T)
        .where(and(eq(T.userId, userId), eq(T.status, 'pending')))
        .orderBy(desc(T.createdAt))
      return rows.map((r) => ({
        metric: r.metric,
        currentValue: r.currentValue,
        proposedValue: r.proposedValue,
        confidence: r.confidence,
        method: ((r.evidence as { method?: unknown }).method as string | undefined) ?? null,
        createdAt: r.createdAt.toISOString().slice(0, 10),
      }))
    },

    async listTests(limit) {
      const T = schema.testingHistory
      const rows = await db.select().from(T).where(eq(T.userId, userId)).orderBy(desc(T.testedAt)).limit(limit)
      return rows.map((r) => ({
        testType: r.testType,
        value: r.value,
        unit: r.unit,
        testedAt: r.testedAt.toISOString().slice(0, 10),
        notes: r.notes,
      }))
    },

    getFitnessSeries(from, to) {
      return loadFitnessSeries(userId, from, to)
    },

    async getPlanWindow(from, to): Promise<PlanWindow | null> {
      const plan = await db.query.trainingPlans.findFirst({
        where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
      })
      if (!plan || plan.endDate < from || plan.startDate > to) return null
      const [weeks, sessions, overrides, moves] = await Promise.all([
        db.query.planWeeks.findMany({ where: eq(schema.planWeeks.planId, plan.id), orderBy: [asc(schema.planWeeks.weekNumber)] }),
        db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, plan.id) }),
        db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, plan.id) }),
        db.query.sessionScheduleOverrides.findMany({ where: eq(schema.sessionScheduleOverrides.planId, plan.id) }),
      ])
      const merged = mergePlanSessions(sessions, overrides, moves).filter(
        (s) => s.scheduledDate >= from && s.scheduledDate <= to,
      )
      const weekNumbers = new Set(merged.map((s) => s.weekNumber))
      return {
        plan: { id: plan.id, name: plan.name, startDate: plan.startDate, endDate: plan.endDate },
        weeks: weeks
          .filter((w) => weekNumbers.has(w.weekNumber))
          .map((w) => ({ weekNumber: w.weekNumber, phase: w.phase, focus: w.focus, targetMinutes: w.targetLoad })),
        sessions: merged.map((s) => ({
          id: s.id,
          sessionKey: s.sessionKey,
          weekNumber: s.weekNumber,
          date: s.scheduledDate,
          type: s.type,
          title: s.title,
          durationMin: s.durationMin,
          description: s.description,
          workoutText: typeof s.target.workoutText === 'string' ? s.target.workoutText : null,
          target: s.target,
          moved: s.moved,
        })),
      }
    },

    async listRaces(fromIso) {
      const R = schema.races
      const rows = await db
        .select()
        .from(R)
        .where(and(eq(R.userId, userId), gte(R.raceDate, fromIso)))
        .orderBy(asc(R.raceDate))
      return rows.map((r) => ({ name: r.name, distance: r.distance, date: r.raceDate, location: r.location, notes: r.notes }))
    },

    listNotes({ kinds, includeArchived }) {
      return listNotes(userId, today, { kinds, status: includeArchived ? 'all' : 'active' })
    },

    async getDurability(externalIds) {
      return (await loadDurabilityCache(db, userId, externalIds)).records
    },

    getWorkoutSettings() {
      return getWorkoutSettings(userId)
    },

    async getLaps(externalId) {
      if (creds === undefined) creds = await loadCredentials(db, userId)
      if (!creds || !/^i\d+$/.test(externalId)) return []
      const [own] = await db
        .select({ id: W.id, trackFix: W.trackFix })
        .from(W)
        .where(and(userLiveWorkouts(userId), eq(W.externalId, externalId)))
        .limit(1)
      if (!own) return []
      return correctReplayLaps(parseIntervalLaps(await fetchRawIntervals(creds, externalId), 0), own.trackFix as unknown as TrackFix | null)
    },

    getPlanSlice() {
      slice ??= buildCoachContext(userId).then((c) => c?.slice ?? null)
      return slice
    },

    async listFeedback(externalIds) {
      const out = new Map<string, ActivityFeedback>()
      if (!externalIds.length) return out
      const D = schema.activityDebriefs
      const rows = await db
        .select({ externalId: D.externalId, rpe: D.feelRpe, note: D.feelNote, summary: D.summary })
        .from(D)
        .where(and(eq(D.userId, userId), inArray(D.externalId, externalIds)))
      for (const r of rows) {
        if (r.rpe === null && !r.note && !r.summary) continue
        out.set(r.externalId, { rpe: r.rpe, note: r.note, debrief: r.summary })
      }
      return out
    },
  }
}
