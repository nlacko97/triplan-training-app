import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { useDb, schema } from '../../db/client'
import { localTodayIso } from '../../utils/date-tz'
import { mergePlanSessions } from '../../utils/plan-merge'
import { userLiveWorkouts } from '../../utils/workouts'
import { loadFitnessSeries } from '../insights/fitness'
import type { ReadinessInput } from '~~/shared/readiness'
import type { ReviewSessionInput } from './classify'
import {
  addDays,
  computeWeeklyReview,
  type ReviewInput,
  type ReviewWorkout,
} from './engine'
import { signalsFromReviews } from './signals'
import type {
  ReviewFinding,
  ReviewSignals,
  ReviewSport,
  WeeklyReview,
  WeeklyReviewDto,
  WeeklyReviewMetrics,
} from './types'

/**
 * DB layer for the weekly review: loads a week's merged plan, workouts,
 * reconciliation matches, logs and fitness, hands them to the pure engine, and
 * persists the result in `weekly_reviews`.
 */

type Db = ReturnType<typeof useDb>

export type PlanWeekData = {
  plan: typeof schema.trainingPlans.$inferSelect
  timezone: string
  today: string
  weekNumber: number
  weekStartDate: string
  weekEndDate: string
  phase: string
  targetMin: number | null
  isRaceWeek: boolean
  sessions: Array<ReviewSessionInput & { source: string }>
  /** Hard-ish sessions in the adjacent weeks (boundary adjacency checks). */
  neighborSessions: ReviewSessionInput[]
}

export function weekStartOf(planStart: string, weekNumber: number): string {
  return addDays(planStart, (weekNumber - 1) * 7)
}

export function weekNumberOf(planStart: string, weeksCount: number, iso: string): number {
  const days = Math.floor(
    (Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${planStart}T00:00:00Z`)) / 86_400_000,
  )
  return Math.min(weeksCount, Math.max(1, Math.floor(days / 7) + 1))
}

export async function loadTimezone(db: Db, userId: string): Promise<string> {
  const [cfg, u] = await Promise.all([
    db.query.intervalsIcuConfig.findFirst({
      where: eq(schema.intervalsIcuConfig.userId, userId),
      columns: { timezone: true },
    }),
    db.query.user.findFirst({ where: eq(schema.user.id, userId), columns: { timezone: true } }),
  ])
  return cfg?.timezone || u?.timezone || 'UTC'
}

export async function loadActivePlan(db: Db, userId: string) {
  return db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
  })
}

/** Plan + the merged sessions of one week (and the neighbouring weeks). */
export async function loadPlanWeek(
  userId: string,
  weekNumber: number | 'current' | 'last_completed',
): Promise<PlanWeekData | null> {
  const db = useDb()
  const plan = await loadActivePlan(db, userId)
  if (!plan) return null
  const timezone = await loadTimezone(db, userId)
  const today = localTodayIso(timezone)

  let wn: number
  if (weekNumber === 'current') wn = weekNumberOf(plan.startDate, plan.weeksCount, today)
  else if (weekNumber === 'last_completed') {
    const cur = weekNumberOf(plan.startDate, plan.weeksCount, today)
    const curEnd = addDays(weekStartOf(plan.startDate, cur), 6)
    wn = curEnd < today ? cur : cur - 1
    if (today < plan.startDate) wn = 0
  } else wn = weekNumber
  if (wn < 1 || wn > plan.weeksCount) return null

  const [weekRow, sessionRows, overrides, moves, planRaceRows] = await Promise.all([
    db.query.planWeeks.findFirst({
      where: and(eq(schema.planWeeks.planId, plan.id), eq(schema.planWeeks.weekNumber, wn)),
    }),
    db.query.planSessions.findMany({
      where: and(
        eq(schema.planSessions.planId, plan.id),
        gte(schema.planSessions.weekNumber, Math.max(1, wn - 1)),
        lte(schema.planSessions.weekNumber, wn + 1),
      ),
      orderBy: [asc(schema.planSessions.scheduledDate)],
    }),
    db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, plan.id) }),
    db.query.sessionScheduleOverrides.findMany({
      where: eq(schema.sessionScheduleOverrides.planId, plan.id),
    }),
    db.query.planRaces.findMany({ where: eq(schema.planRaces.planId, plan.id) }),
  ])
  if (!weekRow) return null

  const weekStartDate = weekStartOf(plan.startDate, wn)
  const weekEndDate = addDays(weekStartDate, 6)
  let isRaceWeek = false
  if (planRaceRows.length) {
    const races = await db.query.races.findMany({
      where: inArray(schema.races.id, planRaceRows.map((r) => r.raceId)),
    })
    isRaceWeek = races.some((r) => r.raceDate >= weekStartDate && r.raceDate <= weekEndDate)
  }

  const merged = mergePlanSessions(sessionRows, overrides, moves).map((s) => ({
    id: s.id,
    sessionKey: s.sessionKey,
    weekNumber: s.weekNumber,
    scheduledDate: s.scheduledDate,
    dayOfWeek: s.dayOfWeek ?? 1,
    type: s.type,
    title: s.title,
    description: s.description,
    durationMin: s.durationMin,
    target: s.target,
    source: s.source,
  }))

  return {
    plan,
    timezone,
    today,
    weekNumber: wn,
    weekStartDate,
    weekEndDate,
    phase: weekRow.phase,
    targetMin: weekRow.targetLoad,
    isRaceWeek,
    // A session moved across a week boundary lives in its original row's
    // week, so select by effective date rather than weekNumber.
    sessions: merged.filter((s) => s.scheduledDate >= weekStartDate && s.scheduledDate <= weekEndDate),
    neighborSessions: merged.filter((s) => s.scheduledDate < weekStartDate || s.scheduledDate > weekEndDate),
  }
}

const SPORT_MAP: Record<string, ReviewSport> = {
  run: 'run',
  bike: 'bike',
  swim: 'swim',
  strength: 'strength',
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

export function toReviewWorkout(row: {
  externalId: string
  workoutDate: string | null
  sportType: string | null
  payload: unknown
}): ReviewWorkout {
  const p = (row.payload ?? {}) as Record<string, unknown>
  const sportRaw = typeof p.sport === 'string' ? p.sport : (row.sportType ?? '')
  const durationSec = numOrNull(p.durationSec) ?? numOrNull(p.movingTimeSec) ?? 0
  const rpe = numOrNull(p.perceivedExertion)
  return {
    id: row.externalId,
    date: (typeof p.date === 'string' ? p.date : null) ?? row.workoutDate ?? '',
    sport: SPORT_MAP[sportRaw.toLowerCase()] ?? 'other',
    title: typeof p.title === 'string' ? p.title : '',
    durationMin: Math.round(durationSec / 60),
    load: numOrNull(p.trainingLoad),
    // Out-of-range values exist for some users (see intervals-rpe-field-mismap).
    rpe: rpe !== null && rpe >= 1 && rpe <= 10 ? rpe : null,
    hrZoneTimesSec: Array.isArray(p.hrZoneTimesSec) ? (p.hrZoneTimesSec as number[]) : null,
    powerZoneTimesSec: Array.isArray(p.powerZoneTimesSec)
      ? (p.powerZoneTimesSec as Array<{ id: string; secs: number }>)
      : null,
    paceZoneTimesSec: Array.isArray(p.paceZoneTimesSec) ? (p.paceZoneTimesSec as number[]) : null,
  }
}

/** Assemble the engine input for a loaded week. `asOf` defaults to local today. */
export async function buildReviewInput(
  userId: string,
  data: PlanWeekData,
  asOf: string = data.today,
): Promise<ReviewInput> {
  const db = useDb()
  const { plan, weekNumber, weekStartDate, weekEndDate } = data
  const wellnessFrom = addDays(weekEndDate, -75)

  const [workoutRows, logRows, matchRows, checkin, wellnessRows, fitness] = await Promise.all([
    db.query.intervalsIcuWorkouts.findMany({
      where: and(
        userLiveWorkouts(userId),
        gte(schema.intervalsIcuWorkouts.workoutDate, weekStartDate),
        lte(schema.intervalsIcuWorkouts.workoutDate, weekEndDate),
      ),
    }),
    db.query.sessionLogs.findMany({
      where: and(
        eq(schema.sessionLogs.userId, userId),
        eq(schema.sessionLogs.planId, plan.id),
        eq(schema.sessionLogs.weekNumber, weekNumber),
      ),
    }),
    db.query.reconciliationMatches.findMany({
      where: and(
        eq(schema.reconciliationMatches.userId, userId),
        eq(schema.reconciliationMatches.planId, plan.id),
      ),
    }),
    db.query.weeklyCheckins.findFirst({
      where: and(
        eq(schema.weeklyCheckins.userId, userId),
        eq(schema.weeklyCheckins.weekNumber, weekNumber),
      ),
    }),
    db.query.intervalsIcuWellness.findMany({
      where: and(
        eq(schema.intervalsIcuWellness.userId, userId),
        gte(schema.intervalsIcuWellness.entryDate, wellnessFrom),
        lte(schema.intervalsIcuWellness.entryDate, weekEndDate),
      ),
      orderBy: [desc(schema.intervalsIcuWellness.entryDate)],
    }),
    loadFitnessSeries(userId, addDays(weekStartDate, -7), weekEndDate).catch(() => []),
  ])

  const wellness: ReadinessInput[] = wellnessRows.map((r) => {
    const p = (r.payload ?? {}) as Record<string, unknown>
    return {
      date: r.entryDate,
      hrvRmssd: numOrNull(p.hrvRmssd),
      restingHr: numOrNull(p.restingHr),
      sleepScore: numOrNull(p.sleepScore),
      sleepDurationSec: numOrNull(p.sleepDurationSec),
      readiness: numOrNull(p.readiness),
    }
  })

  return {
    planId: plan.id,
    weekNumber,
    weekStartDate,
    phase: data.phase,
    isRaceWeek: data.isRaceWeek,
    targetMin: data.targetMin,
    asOf,
    sessions: data.sessions,
    logs: logRows.map((l) => ({
      sessionKey: l.sessionKey,
      completed: l.completed,
      skipped: l.skipped,
      rpe: l.rpe !== null && l.rpe >= 1 && l.rpe <= 10 ? l.rpe : null,
      actualDurationMin: l.actualDurationMin,
    })),
    matches: matchRows
      .filter((m) => m.weekNumber === weekNumber)
      .map((m) => ({
        sessionKey: m.sessionKey,
        status: m.status,
        primaryWorkoutId: m.primaryWorkoutId,
        secondaryWorkoutId: m.secondaryWorkoutId,
      })),
    workouts: workoutRows.map(toReviewWorkout),
    fitness: fitness.map((p) => ({ date: p.date, ctl: p.ctl, atl: p.atl, tsb: p.tsb })),
    wellness,
    checkin: checkin
      ? { sleep: checkin.sleep, soreness: checkin.soreness, motivation: checkin.motivation }
      : null,
  }
}

export async function computeReviewLive(
  userId: string,
  data: PlanWeekData,
  asOf?: string,
): Promise<WeeklyReview> {
  return computeWeeklyReview(await buildReviewInput(userId, data, asOf))
}

/** Coach prompt that carries the findings into /coach?prompt=… */
export function coachPromptFor(weekNumber: number, findings: ReviewFinding[]): string {
  const lines = findings.map((f) => `- ${f.title}: ${f.detail}`)
  return `Here is my week ${weekNumber} review:\n${lines.join('\n')}\n\nWhat should I change in the coming weeks?`
}

export function toDto(
  review: WeeklyReview,
  extra: { persisted: boolean; createdAt: Date | null },
): WeeklyReviewDto {
  return {
    ...review,
    planId: review.metrics.planId,
    weekNumber: review.metrics.weekNumber,
    persisted: extra.persisted,
    createdAt: extra.createdAt ? extra.createdAt.toISOString() : null,
    coachPrompt: coachPromptFor(review.metrics.weekNumber, review.findings),
  }
}

export async function getStoredReview(userId: string, planId: number, weekNumber: number) {
  try {
    return await useDb().query.weeklyReviews.findFirst({
      where: and(
        eq(schema.weeklyReviews.userId, userId),
        eq(schema.weeklyReviews.planId, planId),
        eq(schema.weeklyReviews.weekNumber, weekNumber),
      ),
    })
  } catch {
    // Table not migrated yet — behave as "nothing stored".
    return undefined
  }
}

/**
 * When anything a week's review reads last changed: its reconciliation
 * matches and session logs, the plan's overrides and moves, and the workouts
 * in the week (synced or tombstoned). A stored review older than this is stale
 * — e.g. the Sunday pass ran before the long ride synced, or a session was
 * paired with an activity afterwards.
 */
export async function reviewInputsChangedAt(
  userId: string,
  planId: number,
  weekNumber: number,
  weekStartDate: string,
  weekEndDate: string,
): Promise<Date | null> {
  const db = useDb()
  const latest = (col: AnyPgColumn) => sql<string | null>`max(${col})`
  const [m, l, o, c, w] = await Promise.all([
    db
      .select({ t: latest(schema.reconciliationMatches.updatedAt) })
      .from(schema.reconciliationMatches)
      .where(and(
        eq(schema.reconciliationMatches.userId, userId),
        eq(schema.reconciliationMatches.planId, planId),
        eq(schema.reconciliationMatches.weekNumber, weekNumber),
      )),
    db
      .select({ t: latest(schema.sessionLogs.updatedAt) })
      .from(schema.sessionLogs)
      .where(and(
        eq(schema.sessionLogs.userId, userId),
        eq(schema.sessionLogs.planId, planId),
        eq(schema.sessionLogs.weekNumber, weekNumber),
      )),
    db
      .select({ t: latest(schema.sessionScheduleOverrides.updatedAt) })
      .from(schema.sessionScheduleOverrides)
      .where(eq(schema.sessionScheduleOverrides.planId, planId)),
    db
      .select({ t: latest(schema.customWorkouts.updatedAt) })
      .from(schema.customWorkouts)
      .where(eq(schema.customWorkouts.planId, planId)),
    db
      .select({ t: sql<string | null>`greatest(max(${schema.intervalsIcuWorkouts.syncedAt}), max(${schema.intervalsIcuWorkouts.deletedAt}))` })
      .from(schema.intervalsIcuWorkouts)
      .where(and(
        eq(schema.intervalsIcuWorkouts.userId, userId),
        gte(schema.intervalsIcuWorkouts.workoutDate, weekStartDate),
        lte(schema.intervalsIcuWorkouts.workoutDate, weekEndDate),
      )),
  ])
  const times = [m, l, o, c, w]
    .map((r) => r[0]?.t)
    .filter((t): t is string => !!t)
    .map((t) => new Date(t).getTime())
  return times.length ? new Date(Math.max(...times)) : null
}

export async function persistReview(
  userId: string,
  review: WeeklyReview,
  weekStartDate: string,
  source: 'scheduled' | 'on_demand',
): Promise<Date> {
  const now = new Date()
  const db = useDb()
  await db
    .insert(schema.weeklyReviews)
    .values({
      userId,
      planId: review.metrics.planId,
      weekNumber: review.metrics.weekNumber,
      weekStartDate,
      metrics: review.metrics as unknown as Record<string, unknown>,
      findings: review.findings as unknown as Array<Record<string, unknown>>,
      source,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        schema.weeklyReviews.userId,
        schema.weeklyReviews.planId,
        schema.weeklyReviews.weekNumber,
      ],
      set: {
        weekStartDate,
        metrics: review.metrics as unknown as Record<string, unknown>,
        findings: review.findings as unknown as Array<Record<string, unknown>>,
        source,
        updatedAt: now,
      },
    })
  return now
}

/** Compute (and by default persist) the review for one week. */
export async function runWeeklyReview(
  userId: string,
  weekNumber: number | 'current' | 'last_completed',
  opts: { source?: 'scheduled' | 'on_demand'; persist?: boolean; asOf?: string } = {},
): Promise<WeeklyReviewDto | null> {
  const data = await loadPlanWeek(userId, weekNumber)
  if (!data) return null
  const review = await computeReviewLive(userId, data, opts.asOf)
  if (opts.persist === false) return toDto(review, { persisted: false, createdAt: null })
  const createdAt = await persistReview(userId, review, data.weekStartDate, opts.source ?? 'on_demand')
  return toDto(review, { persisted: true, createdAt })
}

/**
 * Scheduled pass: for every user with an active plan, review the week that
 * just ended. Run on Sunday evening this is the week containing "today"
 * (treated as fully due); run on any other day it is the previous week.
 */
export async function runScheduledReviews(): Promise<{ ran: number; skipped: number; failed: number }> {
  const db = useDb()
  const plans = await db.query.trainingPlans.findMany({
    where: eq(schema.trainingPlans.status, 'active'),
    columns: { id: true, userId: true, startDate: true, weeksCount: true },
  })
  let ran = 0
  let skipped = 0
  let failed = 0
  for (const p of plans) {
    try {
      const tz = await loadTimezone(db, p.userId)
      const today = localTodayIso(tz)
      if (today < p.startDate) {
        skipped++
        continue
      }
      const cur = weekNumberOf(p.startDate, p.weeksCount, today)
      const curEnd = addDays(weekStartOf(p.startDate, cur), 6)
      const wn = today >= curEnd ? cur : cur - 1
      if (wn < 1) {
        skipped++
        continue
      }
      const weekEnd = addDays(weekStartOf(p.startDate, wn), 6)
      const res = await runWeeklyReview(p.userId, wn, {
        source: 'scheduled',
        asOf: addDays(weekEnd, 1),
      })
      if (res) ran++
      else skipped++
    } catch (err) {
      failed++
      console.error('[review:weekly] failed for user', p.userId, err)
    }
  }
  return { ran, skipped, failed }
}

/** Tier-3 signals for the plan generator. Never throws. */
export async function summarizeRecentReviews(
  userId: string,
  limit = 6,
): Promise<ReviewSignals | null> {
  try {
    const rows = await useDb().query.weeklyReviews.findMany({
      where: eq(schema.weeklyReviews.userId, userId),
      orderBy: [desc(schema.weeklyReviews.weekStartDate)],
      limit,
    })
    return signalsFromReviews(rows.map((r) => r.metrics as unknown as WeeklyReviewMetrics))
  } catch {
    return null
  }
}
