import { and, desc, eq, gte, lte } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { addDaysIso, localTodayIso } from '../../utils/date-tz'
import { loadFitnessSeries } from '../insights/fitness'
import { buildCoachContext } from '../coach/context'
import { computeReadinessDetail, READINESS_HISTORY_DAYS } from '~~/shared/readiness'
import type { EngineInput, RpeEntry } from './engine'

/**
 * DB loader for the readiness engine. Read-only: gathers wellness, fitness,
 * RPE, the latest weekly check-in and today's plan slice into an EngineInput.
 */

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

export type LoadedInput = {
  userId: string
  planId: number | null
  timezone: string
  input: EngineInput
}

export async function loadEngineInput(userId: string): Promise<LoadedInput> {
  const db = useDb()
  const ctx = await buildCoachContext(userId)
  let timezone = ctx?.timezone ?? null
  if (!timezone) {
    const cfg = await db.query.intervalsIcuConfig.findFirst({
      where: eq(schema.intervalsIcuConfig.userId, userId),
      columns: { timezone: true },
    })
    timezone = cfg?.timezone ?? 'UTC'
  }
  const todayIso = ctx?.todayIso ?? localTodayIso(timezone)

  const wellnessFrom = addDaysIso(todayIso, -(READINESS_HISTORY_DAYS + 3))
  const rpeFrom = addDaysIso(todayIso, -3)

  const [wellnessRows, fitness, activityRows, logRows, checkinRow] = await Promise.all([
    db.query.intervalsIcuWellness.findMany({
      where: and(
        eq(schema.intervalsIcuWellness.userId, userId),
        gte(schema.intervalsIcuWellness.entryDate, wellnessFrom),
        lte(schema.intervalsIcuWellness.entryDate, todayIso),
      ),
    }),
    loadFitnessSeries(userId, addDaysIso(todayIso, -8), todayIso).catch(() => []),
    db.query.intervalsIcuWorkouts.findMany({
      where: and(
        userLiveWorkouts(userId),
        gte(schema.intervalsIcuWorkouts.workoutDate, rpeFrom),
        lte(schema.intervalsIcuWorkouts.workoutDate, todayIso),
      ),
      columns: { workoutDate: true, payload: true },
    }),
    db.query.sessionLogs.findMany({
      where: and(
        eq(schema.sessionLogs.userId, userId),
        gte(schema.sessionLogs.sessionDate, rpeFrom),
        lte(schema.sessionLogs.sessionDate, todayIso),
      ),
    }),
    db.query.weeklyCheckins.findFirst({
      where: eq(schema.weeklyCheckins.userId, userId),
      orderBy: [desc(schema.weeklyCheckins.checkinAt)],
    }),
  ])

  const readiness = wellnessRows.length
    ? computeReadinessDetail(
        wellnessRows.map((row) => {
          const p = (row.payload ?? {}) as Record<string, unknown>
          return {
            date: row.entryDate,
            hrvRmssd: num(p.hrvRmssd),
            restingHr: num(p.restingHr),
            sleepScore: num(p.sleepScore),
            sleepDurationSec: num(p.sleepDurationSec),
            readiness: num(p.readiness),
          }
        }),
        { today: todayIso },
      )
    : null

  // Fitness: today's point (or the latest real one) + CTL 7 days earlier.
  const pts = fitness.filter((p) => p.date <= todayIso)
  const last = pts[pts.length - 1] ?? null
  const weekAgo = last ? pts.find((p) => p.date === addDaysIso(last.date, -7)) ?? null : null
  const fit = last
    ? { ctl: last.ctl, atl: last.atl, tsb: last.tsb, ctl7dAgo: weekAgo?.ctl ?? null }
    : null

  const rpe: RpeEntry[] = []
  for (const a of activityRows) {
    const p = (a.payload ?? {}) as Record<string, unknown>
    const v = num(p.perceivedExertion)
    if (a.workoutDate && v !== null && v >= 1 && v <= 10) {
      rpe.push({
        date: a.workoutDate,
        rpe: v,
        label: typeof p.title === 'string' ? p.title : null,
        source: 'activity',
      })
    }
  }
  for (const l of logRows) {
    if (l.sessionDate && l.rpe !== null && l.rpe >= 1 && l.rpe <= 10) {
      rpe.push({ date: l.sessionDate, rpe: l.rpe, label: null, source: 'log' })
    }
  }

  const checkin = checkinRow
    ? {
        date: localDate(checkinRow.checkinAt, timezone),
        sleep: checkinRow.sleep,
        soreness: checkinRow.soreness,
        motivation: checkinRow.motivation,
      }
    : null

  // Today's sessions that are already logged or matched to a synced workout.
  const doneSessionIds: number[] = []
  if (ctx) {
    const todays = ctx.slice.weeks.flatMap((w) => w.sessions).filter((s) => s.scheduledDate === todayIso)
    if (todays.length) {
      const [logs, matches] = await Promise.all([
        db.query.sessionLogs.findMany({ where: eq(schema.sessionLogs.userId, userId) }),
        db.query.reconciliationMatches.findMany({
          where: and(
            eq(schema.reconciliationMatches.userId, userId),
            eq(schema.reconciliationMatches.planId, ctx.slice.planId),
          ),
        }),
      ])
      for (const s of todays) {
        const logged = logs.some(
          (l) => l.sessionKey === s.sessionKey && l.weekNumber === s.weekNumber && (l.completed || l.skipped),
        )
        const matched = matches.some(
          (m) =>
            m.sessionKey === s.sessionKey &&
            (m.weekNumber === null || m.weekNumber === s.weekNumber) &&
            m.primaryWorkoutId &&
            (m.status === 'matched_auto' || m.status === 'manual_locked'),
        )
        if (logged || matched) doneSessionIds.push(s.id)
      }
    }
  }

  return {
    userId,
    planId: ctx?.slice.planId ?? null,
    timezone,
    input: {
      todayIso,
      readiness,
      fitness: fit,
      rpe,
      checkin,
      slice: ctx?.slice ?? null,
      doneSessionIds,
    },
  }
}

function localDate(d: Date, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d)
  } catch {
    return d.toISOString().slice(0, 10)
  }
}
