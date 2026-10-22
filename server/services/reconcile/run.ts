import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { addDaysIso, localTodayIso } from '../../utils/date-tz'
import type { Activity } from '../sync/normalize'
import {
  reconcilePlanSessions,
  activityToWorkoutInput,
  type MatchRow,
  type TaskRow,
  type ReconcileResult,
  type WorkoutInput,
  type ManualLogInput,
} from './engine'
import { buildReconcilePlanned } from './planned'
import { fromDbTaskId, toDbTaskId } from './ids'

/**
 * Orchestration layer: reads plan + workouts + manual logs from Postgres, runs
 * the pure engine, and persists matches + tasks. Designed to be safe to call
 * after every sync — the engine is deterministic and respects manual locks, so
 * re-running won't clobber athlete decisions.
 *
 * All match/task state is scoped to the active plan: LLM session keys (e.g.
 * `sat_long_ride`) recur across plans, so state from an archived plan must
 * never leak into (or be overwritten by) the current one.
 */

export type RunReconciliationResult = {
  algorithmVersion: string
  summary: ReconcileResult['summary']
  result: ReconcileResult | null
  reason?: 'no_plan'
}

const WINDOW_BEFORE_DAYS = 14
const WINDOW_AFTER_DAYS = 14
/** Rows per multi-row INSERT — well under Postgres' 65535 bind-param cap. */
const UPSERT_CHUNK = 500

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

export async function runReconciliation(userId: string): Promise<RunReconciliationResult> {
  const db = useDb()

  const plan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
  })
  if (!plan) {
    return {
      algorithmVersion: 'recon-v1.2.0',
      summary: {
        processedSessions: 0,
        autoMatched: 0,
        reviewRequired: 0,
        needsInput: 0,
        manualLocked: 0,
        unmatched: 0,
        openTasks: 0,
        totalTasks: 0,
        totalOutcomes: 0,
      },
      result: null,
      reason: 'no_plan',
    }
  }

  // Limit the active reconciliation window so we don't try to match sessions
  // that haven't happened yet or activities from before the plan started.
  // "Today" is the athlete's local date — a 01:00 run in UTC+3 belongs to
  // their today, not UTC's yesterday.
  const [syncConfig, userRow] = await Promise.all([
    db.query.intervalsIcuConfig.findFirst({
      where: eq(schema.intervalsIcuConfig.userId, userId),
      columns: { timezone: true },
    }),
    db.query.user.findFirst({
      where: eq(schema.user.id, userId),
      columns: { timezone: true },
    }),
  ])
  const today = localTodayIso(syncConfig?.timezone ?? userRow?.timezone)
  const windowStart = addDaysIso(today, -WINDOW_BEFORE_DAYS)
  const windowEnd = addDaysIso(today, WINDOW_AFTER_DAYS)

  const [sessionRows, overrideRows, scheduleRows, workoutRows, logRows, matchRows, taskRows] =
    await Promise.all([
      // Whole plan (a few hundred rows at most), not a date-filtered slice:
      // schedule moves can pull a session into the window from anywhere, so the
      // window filter has to run on the *effective* date after merging.
      db.query.planSessions.findMany({
        where: eq(schema.planSessions.planId, plan.id),
        orderBy: [asc(schema.planSessions.scheduledDate)],
      }),
      // Coach/UI edits: type/duration/target overrides + `deleted: true`.
      db.query.customWorkouts.findMany({
        where: eq(schema.customWorkouts.planId, plan.id),
      }),
      db.query.sessionScheduleOverrides.findMany({
        where: eq(schema.sessionScheduleOverrides.planId, plan.id),
      }),
      db.query.intervalsIcuWorkouts.findMany({
        where: and(
          userLiveWorkouts(userId),
          gte(schema.intervalsIcuWorkouts.workoutDate, windowStart),
          lte(schema.intervalsIcuWorkouts.workoutDate, windowEnd),
        ),
      }),
      db.query.sessionLogs.findMany({
        where: and(eq(schema.sessionLogs.userId, userId), eq(schema.sessionLogs.planId, plan.id)),
      }),
      db.query.reconciliationMatches.findMany({
        where: and(
          eq(schema.reconciliationMatches.userId, userId),
          eq(schema.reconciliationMatches.planId, plan.id),
        ),
      }),
      db.query.reconciliationTasks.findMany({
        where: and(
          eq(schema.reconciliationTasks.userId, userId),
          eq(schema.reconciliationTasks.planId, plan.id),
        ),
      }),
    ])

  const { planned, deletedKeys, futureKeys } = buildReconcilePlanned(
    sessionRows,
    overrideRows,
    scheduleRows,
    { start: windowStart, end: windowEnd },
  )

  const workouts: WorkoutInput[] = workoutRows.map((row) =>
    activityToWorkoutInput(row.payload as unknown as Activity),
  )

  const manualLogs: ManualLogInput[] = logRows.map((l) => ({
    sessionKey: `${l.sessionKey}_${l.weekNumber}`,
    weekNumber: l.weekNumber,
    completed: l.completed,
    skipped: l.skipped,
    rpe: l.rpe,
    notes: l.notes,
    actualDurationMin: l.actualDurationMin,
  }))

  const existingMatches: Record<string, MatchRow> = {}
  for (const m of matchRows) {
    existingMatches[m.sessionKey] = {
      sessionKey: m.sessionKey,
      sessionId: deriveSessionId(m.sessionKey),
      weekNumber: m.weekNumber ?? 0,
      status: m.status as MatchRow['status'],
      confidence: m.confidence !== null ? m.confidence / 1000 : null,
      primaryWorkoutId: m.primaryWorkoutId,
      secondaryWorkoutId: m.secondaryWorkoutId,
      candidateWorkoutIds: m.candidateWorkoutIds ?? [],
      reasonCodes: m.reasonCodes ?? [],
      algorithmVersion: m.algorithmVersion ?? 'recon-v1.2.0',
      matchedAt: m.matchedAt ? m.matchedAt.toISOString() : null,
      updatedAt: m.updatedAt.toISOString(),
    }
  }

  // The engine works in un-namespaced task ids; DB ids carry a plan prefix
  // (see ./ids). Legacy un-prefixed rows map onto the same engine id so their
  // status (e.g. dismissed) carries forward; a prefixed row wins if both exist.
  const existingTasks: Record<string, TaskRow> = {}
  for (const t of taskRows) {
    const engineId = fromDbTaskId(t.id)
    if (existingTasks[engineId] && engineId === t.id) continue
    existingTasks[engineId] = {
      id: engineId,
      type: t.type as TaskRow['type'],
      status: t.status as TaskRow['status'],
      sessionKey: t.sessionKey,
      payload: t.payload ?? {},
      createdAt: t.createdAt.toISOString(),
      resolvedAt: t.resolvedAt ? t.resolvedAt.toISOString() : null,
    }
  }

  const result = reconcilePlanSessions({
    plannedSessions: planned,
    workouts,
    manualLogs,
    existingMatches,
    existingTasks,
    todayIso: today,
  })

  // Persist matches that come from sessions in the window. We never touch rows
  // outside this window — future weeks keep their existing state.
  const windowSessionKeys = new Set(planned.map((p) => `${p.sessionId}_${p.weekNumber}`))
  const now = new Date()
  const matchValues = Object.values(result.matches)
    .filter((m) => windowSessionKeys.has(m.sessionKey))
    .map((m) => ({
      userId,
      planId: plan.id,
      sessionKey: m.sessionKey,
      weekNumber: m.weekNumber,
      status: m.status,
      confidence: m.confidence !== null ? Math.round(m.confidence * 1000) : null,
      primaryWorkoutId: m.primaryWorkoutId,
      secondaryWorkoutId: m.secondaryWorkoutId,
      candidateWorkoutIds: m.candidateWorkoutIds,
      reasonCodes: m.reasonCodes,
      algorithmVersion: m.algorithmVersion,
      matchedAt: m.matchedAt ? new Date(m.matchedAt) : null,
      updatedAt: now,
    }))

  const taskValues = Object.values(result.tasks)
    .filter((t) => windowSessionKeys.has(t.sessionKey))
    .map((t) => ({
      id: toDbTaskId(plan.id, t.id),
      userId,
      planId: plan.id,
      sessionKey: t.sessionKey,
      type: t.type,
      status: t.status,
      payload: t.payload,
      createdAt: new Date(t.createdAt),
      resolvedAt: t.resolvedAt ? new Date(t.resolvedAt) : null,
    }))
  const newTaskIds = new Set(taskValues.map((t) => t.id))

  // Garbage-collect tasks the engine no longer produces for: in-window
  // sessions (completed/removed), soft-deleted sessions (no "missed" nag for a
  // session the coach removed), and sessions moved past the window. Also drops
  // legacy un-prefixed rows superseded above. Other out-of-window rows are
  // untouched.
  const obsoleteTaskIds = taskRows
    .filter(
      (t) =>
        (windowSessionKeys.has(t.sessionKey) ||
          deletedKeys.has(t.sessionKey) ||
          futureKeys.has(t.sessionKey)) &&
        !newTaskIds.has(t.id),
    )
    .map((t) => t.id)

  await db.transaction(async (tx) => {
    for (const rows of chunk(matchValues, UPSERT_CHUNK)) {
      await tx
        .insert(schema.reconciliationMatches)
        .values(rows)
        .onConflictDoUpdate({
          target: [
            schema.reconciliationMatches.userId,
            schema.reconciliationMatches.planId,
            schema.reconciliationMatches.sessionKey,
          ],
          set: {
            weekNumber: sql`excluded.week_number`,
            status: sql`excluded.status`,
            confidence: sql`excluded.confidence`,
            primaryWorkoutId: sql`excluded.primary_workout_id`,
            secondaryWorkoutId: sql`excluded.secondary_workout_id`,
            candidateWorkoutIds: sql`excluded.candidate_workout_ids`,
            reasonCodes: sql`excluded.reason_codes`,
            algorithmVersion: sql`excluded.algorithm_version`,
            matchedAt: sql`excluded.matched_at`,
            updatedAt: sql`excluded.updated_at`,
          },
        })
    }

    for (const rows of chunk(taskValues, UPSERT_CHUNK)) {
      await tx
        .insert(schema.reconciliationTasks)
        .values(rows)
        .onConflictDoUpdate({
          target: [schema.reconciliationTasks.userId, schema.reconciliationTasks.id],
          set: {
            planId: sql`excluded.plan_id`,
            sessionKey: sql`excluded.session_key`,
            type: sql`excluded.type`,
            status: sql`excluded.status`,
            payload: sql`excluded.payload`,
            resolvedAt: sql`excluded.resolved_at`,
          },
        })
    }

    if (obsoleteTaskIds.length > 0) {
      await tx
        .delete(schema.reconciliationTasks)
        .where(
          and(
            eq(schema.reconciliationTasks.userId, userId),
            eq(schema.reconciliationTasks.planId, plan.id),
            inArray(schema.reconciliationTasks.id, obsoleteTaskIds),
          ),
        )
    }
  })

  return {
    algorithmVersion: result.algorithmVersion,
    summary: result.summary,
    result,
  }
}

function deriveSessionId(sessionKey: string): string {
  // sessionKey is `${sessionId}_${weekNumber}` — strip the trailing _N.
  const match = sessionKey.match(/^(.+)_(\d+)$/)
  return match?.[1] ?? sessionKey
}

/**
 * Run reconciliation for every user with an active plan + connected sync.
 * Used by the scheduled task and on-demand via API.
 */
export async function runScheduledReconciliations(): Promise<{ ran: number; failed: number }> {
  const db = useDb()
  const targets = await db.query.intervalsIcuConfig.findMany({
    where: eq(schema.intervalsIcuConfig.connected, true),
  })
  let ran = 0
  let failed = 0
  for (const t of targets) {
    try {
      await runReconciliation(t.userId)
      ran += 1
    } catch (err) {
      console.error('[reconcile] failed for user', t.userId, err)
      failed += 1
    }
  }
  return { ran, failed }
}
