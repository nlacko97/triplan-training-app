import { and, asc, desc, eq, gte, lte } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { addDays, isoDate, parseISO } from '../plan/date'
import { localTodayIso } from '../../utils/date-tz'
import { userLiveWorkouts } from '../../utils/workouts'
import type {
  ApiPlanSession,
  PlanPhase,
  PlanSessionType,
  SessionTarget,
} from '~~/shared/schemas/plan'
import type { PlanSlice, PlanSliceSession, PlanSliceWeek } from './types'
import {
  computeWellnessBaselines,
  mapSyncedWorkout,
  mapWellnessRow,
  pickFitness,
  type CoachSyncedWorkout,
  type CoachWellnessEntry,
  type FitnessSnapshot,
  type WellnessBaselines,
} from './recent'

/**
 * Build everything the coach needs to know about the user for a single chat
 * turn. The slice is the single source of truth — the policy engine, the
 * prompt builder, and the apply engine all read from the same shape, so we
 * never propose a change against stale state.
 */

export type CoachContextResult = {
  slice: PlanSlice
  /** Trimmed plan window (current week ±2) for the system prompt — full plan
   *  blows the context window for long ironman blocks. Policy still sees the
   *  full slice. */
  promptWindow: PlanSliceWeek[]
  currentWeekNumber: number
  /** "Today" in the athlete's local timezone (YYYY-MM-DD). */
  todayIso: string
  /** IANA zone used for `todayIso` (intervals.icu profile, else user setting, else UTC). */
  timezone: string
  athlete: AthleteContext
  recent: RecentContext
  races: RaceContextEntry[]
}

export type AthleteContext = {
  gender: string | null
  dateOfBirth: string | null
  heightCm: number | null
  weightKg: number | null
  maxHr: number | null
  ftpWatts: number | null
  ftpTestDate: string | null
  cssSecondsPer100m: number | null
  cssTestDate: string | null
  thresholdPacePerKmSeconds: number | null
  easyPacePerKmSeconds: number | null
  /** Explicit HR zone upper bounds (bpm), Z1..Z4, when the athlete set them.
   *  Z4 top ≈ LTHR. Null when zones are derived from max HR. */
  hrZoneTopsBpm: [number, number, number, number] | null
  identityText: string | null
  contextText: string | null
}

export type RecentContext = {
  /** Last 14 logged sessions (most recent first). */
  sessionLogs: Array<{
    sessionKey: string
    weekNumber: number
    sessionDate: string | null
    sessionType: string | null
    status: 'completed' | 'skipped'
    actualDurationMin: number | null
    rpe: number | null
    notes: string | null
  }>
  /** Last 14 synced workouts (tombstoned activities excluded). */
  syncedWorkouts: CoachSyncedWorkout[]
  /** Last 3 weekly check-ins. */
  weeklyCheckins: Array<{
    weekNumber: number
    sleep: number | null
    soreness: number | null
    motivation: number | null
    comments: string | null
  }>
  /** Last 14 days of wellness (HRV, RHR, sleep, subjective scores). */
  wellness: CoachWellnessEntry[]
  /** 7-day vs 60-day HRV / RHR baselines — computed signal for the model. */
  wellnessBaselines: WellnessBaselines
  /** Current CTL / ATL / TSB. */
  fitness: FitnessSnapshot
}

export type RaceContextEntry = {
  raceId: number
  name: string
  distance: string
  raceDate: string
  weekNumber: number
  priority: 'A' | 'B' | 'C'
  daysOut: number
}

/* ─────────────────────────── Public entrypoint ────────────────────────── */

export async function buildCoachContext(userId: string): Promise<CoachContextResult | null> {
  const db = useDb()

  const plan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
  })
  if (!plan) return null

  const [weekRows, sessionRows, planRaceRows, overrideRows, scheduleRows] = await Promise.all([
    db.query.planWeeks.findMany({
      where: eq(schema.planWeeks.planId, plan.id),
      orderBy: [asc(schema.planWeeks.weekNumber)],
    }),
    db.query.planSessions.findMany({
      where: eq(schema.planSessions.planId, plan.id),
      orderBy: [asc(schema.planSessions.scheduledDate)],
    }),
    db.query.planRaces.findMany({ where: eq(schema.planRaces.planId, plan.id) }),
    db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, plan.id) }),
    db.query.sessionScheduleOverrides.findMany({
      where: eq(schema.sessionScheduleOverrides.planId, plan.id),
    }),
  ])

  const [icuConfig, userRow] = await Promise.all([
    db.query.intervalsIcuConfig.findFirst({
      where: eq(schema.intervalsIcuConfig.userId, userId),
      columns: { timezone: true },
    }),
    db.query.user.findFirst({ where: eq(schema.user.id, userId), columns: { timezone: true } }),
  ])
  const timezone = resolveTimezone(icuConfig?.timezone, userRow?.timezone)
  const todayIso = localTodayIso(timezone)

  const raceRows = planRaceRows.length
    ? await db.query.races.findMany({ where: eq(schema.races.userId, userId) })
    : []
  const racesById = new Map(raceRows.map((r) => [r.id, r]))

  const startDate = parseISO(plan.startDate)
  const races: RaceContextEntry[] = []
  const raceWeeks = new Set<number>()
  for (const pr of planRaceRows) {
    const r = racesById.get(pr.raceId)
    if (!r) continue
    const raceDate = parseISO(r.raceDate)
    const dayOffset = Math.floor((raceDate.getTime() - startDate.getTime()) / 86_400_000)
    const weekNumber = Math.max(1, Math.floor(dayOffset / 7) + 1)
    raceWeeks.add(weekNumber)
    const daysOut = Math.round((raceDate.getTime() - parseISO(todayIso).getTime()) / 86_400_000)
    races.push({
      raceId: r.id,
      name: r.name,
      distance: r.distance,
      raceDate: r.raceDate,
      weekNumber,
      priority: pr.priority as 'A' | 'B' | 'C',
      daysOut,
    })
  }
  races.sort((a, b) => a.raceDate.localeCompare(b.raceDate))

  /* ─── merge overrides + schedule moves on top of plan_sessions ─── */
  const overrideByKey = new Map<string, Record<string, unknown>>()
  for (const o of overrideRows) {
    overrideByKey.set(`${o.sessionKey}:${o.weekNumber}`, o.payload as Record<string, unknown>)
  }
  const scheduleByKey = new Map<string, string>()
  for (const s of scheduleRows) {
    scheduleByKey.set(`${s.sessionKey}:${s.weekNumber}`, s.newDate)
  }

  const sliceSessions: PlanSliceSession[] = sessionRows
    // Soft-deleted plan sessions (coach `delete_session`) carry a `deleted`
    // flag on their override and must not appear in the slice the coach, policy,
    // or apply engine reason about.
    .filter((s) => overrideByKey.get(`${s.sessionKey}:${s.weekNumber}`)?.deleted !== true)
    .map((s) => {
      const key = `${s.sessionKey}:${s.weekNumber}`
      const override = overrideByKey.get(key)
      const moveDate = scheduleByKey.get(key)
      const target = (s.target ?? {}) as SessionTarget
      const effectiveType =
        (override?.type as PlanSessionType | undefined) ?? (s.type as PlanSessionType)
      const effectiveTitle =
        typeof override?.title === 'string' ? (override.title as string) : s.title
      const effectiveDescription =
        override && 'description' in override
          ? ((override.description as string | null | undefined) ?? null)
          : s.description
      const effectiveDuration =
        override && 'durationMin' in override
          ? ((override.durationMin as number | null | undefined) ?? null)
          : s.durationMin
      const effectiveTarget = (override?.target as SessionTarget | undefined) ?? target
      const scheduledDate = s.source === 'plan' && moveDate ? moveDate : s.scheduledDate
      const dayOfWeek = dayOfWeekFromScheduled(scheduledDate, s.dayOfWeek)
      return {
        id: s.id,
        sessionKey: s.sessionKey,
        weekNumber: s.weekNumber,
        dayOfWeek,
        scheduledDate,
        type: effectiveType,
        title: effectiveTitle,
        description: effectiveDescription,
        durationMin: effectiveDuration,
        target: effectiveTarget,
        source: s.source as 'plan' | 'custom',
        overridden: Boolean(override) && s.source === 'plan',
        baselineDurationMin: s.source === 'plan' ? s.durationMin : null,
      }
    })

  const weeks: PlanSliceWeek[] = weekRows.map((w) => ({
    weekNumber: w.weekNumber,
    phase: w.phase as PlanPhase,
    targetMinutes: w.targetLoad,
    focus: w.focus,
    isRaceWeek: raceWeeks.has(w.weekNumber),
    weekStartDate: isoDate(addDays(startDate, (w.weekNumber - 1) * 7)),
    sessions: sliceSessions
      .filter((s) => s.weekNumber === w.weekNumber)
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)),
  }))

  const slice: PlanSlice = {
    planId: plan.id,
    startDate: plan.startDate,
    endDate: plan.endDate,
    weeksCount: plan.weeksCount,
    weeks,
    raceWeeks,
  }

  /* ─── current week + prompt window (current ±2) ─── */
  const currentWeekNumber = computeCurrentWeekNumber(plan.startDate, plan.weeksCount, todayIso)
  const winStart = Math.max(1, currentWeekNumber - 1)
  const winEnd = Math.min(plan.weeksCount, currentWeekNumber + 2)
  const promptWindow = weeks.filter((w) => w.weekNumber >= winStart && w.weekNumber <= winEnd)

  /* ─── athlete ─── */
  const [profileRow, metricsRow] = await Promise.all([
    db.query.athleteProfiles.findFirst({ where: eq(schema.athleteProfiles.userId, userId) }),
    db.query.athleteMetrics.findFirst({ where: eq(schema.athleteMetrics.userId, userId) }),
  ])
  const profile = (profileRow?.payload ?? {}) as Record<string, unknown>
  const metrics = (metricsRow?.payload ?? {}) as Record<string, unknown>
  const athlete: AthleteContext = {
    gender: (profile.gender as string | null | undefined) ?? null,
    dateOfBirth: (profile.dateOfBirth as string | null | undefined) ?? null,
    heightCm: (profile.heightCm as number | null | undefined) ?? null,
    weightKg: (profile.weightKg as number | null | undefined) ?? null,
    maxHr:
      (profile.maxHr as number | null | undefined) ??
      (metrics.maxHr as number | null | undefined) ??
      null,
    ftpWatts: (metrics.ftpWatts as number | null | undefined) ?? null,
    ftpTestDate: (metrics.ftpTestDate as string | null | undefined) ?? null,
    cssSecondsPer100m: (metrics.cssSecondsPer100m as number | null | undefined) ?? null,
    cssTestDate: (metrics.cssTestDate as string | null | undefined) ?? null,
    thresholdPacePerKmSeconds:
      (metrics.thresholdPacePerKmSeconds as number | null | undefined) ?? null,
    easyPacePerKmSeconds: (metrics.easyPacePerKmSeconds as number | null | undefined) ?? null,
    hrZoneTopsBpm: readHrZoneTops(metrics),
    identityText: (profile.identityText as string | null | undefined) ?? null,
    contextText: (profile.contextText as string | null | undefined) ?? null,
  }

  /* ─── recent activity ─── */
  const fourteenDaysAgo = isoDate(addDays(parseISO(todayIso), -14))
  // 60-day window feeds the HRV / RHR baseline; only the last 14 days are
  // shown to the model row by row.
  const sixtyDaysAgo = isoDate(addDays(parseISO(todayIso), -59))
  const [logRows, checkinRows, wellnessRows, workoutRows] = await Promise.all([
    db.query.sessionLogs.findMany({
      where: and(eq(schema.sessionLogs.userId, userId), eq(schema.sessionLogs.planId, plan.id)),
      orderBy: [desc(schema.sessionLogs.sessionDate)],
      limit: 14,
    }),
    db.query.weeklyCheckins.findMany({
      where: and(
        eq(schema.weeklyCheckins.userId, userId),
        eq(schema.weeklyCheckins.planId, plan.id),
      ),
      orderBy: [desc(schema.weeklyCheckins.weekNumber)],
      limit: 3,
    }),
    db.query.intervalsIcuWellness.findMany({
      where: and(
        eq(schema.intervalsIcuWellness.userId, userId),
        gte(schema.intervalsIcuWellness.entryDate, sixtyDaysAgo),
        lte(schema.intervalsIcuWellness.entryDate, todayIso),
      ),
      orderBy: [desc(schema.intervalsIcuWellness.entryDate)],
      limit: 60,
    }),
    db.query.intervalsIcuWorkouts.findMany({
      where: and(
        userLiveWorkouts(userId),
        gte(schema.intervalsIcuWorkouts.workoutDate, fourteenDaysAgo),
        lte(schema.intervalsIcuWorkouts.workoutDate, todayIso),
      ),
      orderBy: [desc(schema.intervalsIcuWorkouts.workoutDate)],
      limit: 14,
    }),
  ])

  const wellnessAll = wellnessRows.map(mapWellnessRow)
  const recent: RecentContext = {
    sessionLogs: logRows.map((l) => ({
      sessionKey: l.sessionKey,
      weekNumber: l.weekNumber,
      sessionDate: l.sessionDate,
      sessionType: l.sessionType,
      status: l.completed ? 'completed' : 'skipped',
      actualDurationMin: l.actualDurationMin,
      rpe: l.rpe,
      notes: l.notes,
    })),
    syncedWorkouts: workoutRows.map(mapSyncedWorkout),
    weeklyCheckins: checkinRows.map((c) => ({
      weekNumber: c.weekNumber,
      sleep: c.sleep,
      soreness: c.soreness,
      motivation: c.motivation,
      comments: c.comments,
    })),
    wellness: wellnessAll.filter((w) => w.date >= fourteenDaysAgo),
    wellnessBaselines: computeWellnessBaselines(wellnessAll, todayIso),
    fitness: pickFitness(wellnessAll, workoutRows),
  }

  return {
    slice,
    promptWindow,
    currentWeekNumber,
    todayIso,
    timezone,
    athlete,
    recent,
    races,
  }
}

/* ─────────────────────────── Helpers ──────────────────────────────────── */

export function computeCurrentWeekNumber(
  startDateIso: string,
  weeksCount: number,
  todayIso: string = isoDate(new Date()),
): number {
  const start = parseISO(startDateIso)
  const today = parseISO(todayIso)
  const dayOffset = Math.floor((today.getTime() - start.getTime()) / 86_400_000)
  const week = Math.floor(dayOffset / 7) + 1
  if (week < 1) return 1
  if (week > weeksCount) return weeksCount
  return week
}

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** intervals.icu profile zone → user setting → UTC. */
function resolveTimezone(...candidates: Array<string | null | undefined>): string {
  for (const tz of candidates) {
    if (tz && isValidTimeZone(tz)) return tz
  }
  return 'UTC'
}

function readHrZoneTops(
  metrics: Record<string, unknown>,
): [number, number, number, number] | null {
  const tops = [metrics.hrZone1Bpm, metrics.hrZone2Bpm, metrics.hrZone3Bpm, metrics.hrZone4Bpm]
  if (!tops.every((v) => typeof v === 'number' && Number.isFinite(v))) return null
  return tops as [number, number, number, number]
}

function dayOfWeekFromScheduled(scheduledDate: string, fallback: number): number {
  // ISO: Mon = 1 … Sun = 7. UTC date column → safe to parse as Z.
  const d = parseISO(scheduledDate)
  const js = d.getUTCDay() // Sun = 0 … Sat = 6
  if (Number.isNaN(js)) return fallback
  return js === 0 ? 7 : js
}

/* Used by the API DTO mapper. */
export function planSliceSessionToApi(s: PlanSliceSession): ApiPlanSession {
  return {
    id: s.id,
    weekNumber: s.weekNumber,
    dayOfWeek: s.dayOfWeek,
    sessionKey: s.sessionKey,
    type: s.type,
    title: s.title,
    description: s.description,
    durationMin: s.durationMin,
    target: s.target,
    scheduledDate: s.scheduledDate,
    source: s.source,
    overridden: s.overridden,
  }
}
