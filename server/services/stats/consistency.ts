import { and, asc, eq, gte, lte } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { addIso, diffDays, longestBreak, mondayOfIso, planDone, sessionsPerWeek, streaks, typicalWeek, type ActivityLite } from '../../../shared/consistency'
import type { ConsistencyResponse } from '../../../shared/schemas/consistency'
import { buildReconcilePlanned } from '../reconcile/planned'
import { loadAnnotations } from '../progress/load'
import type { Activity } from '../sync/normalize'

/**
 * Data behind the Fitness page's Consistency card: daily load heatmap,
 * streaks (past year), weekday rhythm, longest break (labelled from the
 * notebook) and plan completion from the effective plan + reconciliation.
 * Owner-only: the notebook labels never leave this endpoint's caller.
 */
const MIN_DAYS = 84

export async function loadConsistency(userId: string, requestedDays: number): Promise<ConsistencyResponse> {
  const db = useDb()
  const today = await loadAthleteToday(userId, db)
  const days = Math.max(MIN_DAYS, requestedDays)
  const from = addIso(today, -(days - 1))
  const yearFrom = addIso(today, -364)

  const rows = await db
    .select({ date: schema.intervalsIcuWorkouts.workoutDate, payload: schema.intervalsIcuWorkouts.payload })
    .from(schema.intervalsIcuWorkouts)
    .where(and(userLiveWorkouts(userId), gte(schema.intervalsIcuWorkouts.workoutDate, yearFrom), lte(schema.intervalsIcuWorkouts.workoutDate, today)))
    .orderBy(asc(schema.intervalsIcuWorkouts.workoutDate))

  const byDay = new Map<string, { load: number; count: number }>()
  const sportsByDay = new Map<string, Set<string>>()
  const actList: Array<ActivityLite & { sport: string }> = []
  for (const r of rows) {
    if (!r.date) continue
    const a = r.payload as unknown as Activity
    const cur = byDay.get(r.date) ?? { load: 0, count: 0 }
    cur.load += a.trainingLoad ?? 0
    cur.count++
    byDay.set(r.date, cur)
    if (r.date >= from) actList.push({ date: r.date, sport: a.sport, load: a.trainingLoad ?? 0, minutes: (a.movingTimeSec ?? a.durationSec ?? 0) / 60 })
    const set = sportsByDay.get(r.date) ?? new Set<string>()
    set.add(a.sport)
    sportsByDay.set(r.date, set)
  }
  const trainedDays = [...byDay.keys()]
  const dayList: ConsistencyResponse['days'] = []
  for (let d = from; d <= today; d = addIso(d, 1)) {
    const v = byDay.get(d)
    dayList.push({ date: d, load: Math.round(v?.load ?? 0), count: v?.count ?? 0 })
  }

  const windowDays = trainedDays.filter((d) => d >= from)
  const brk = longestBreak(windowDays, from, today)
  let reason: string | null = null
  if (brk) {
    const ann = await loadAnnotations(userId, { from: brk.start, to: brk.end })
    const hit = ann.markers.find((m) => (m.kind === 'illness' || m.kind === 'injury' || m.kind === 'travel') && (m.end ?? m.date) >= brk.start && m.date <= brk.end)
    reason = hit?.label ?? null
  }

  // Plan completion from the effective plan (overrides + moves) and the reconciliation matches.
  let plan: ConsistencyResponse['plan'] = null
  let plannedForPace: Array<{ date: string; type: string }> | null = null
  let planStart: string | null = null
  const activePlan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
  })
  if (activePlan) {
    const [sessionRows, overrideRows, moveRows, matchRows, logRows] = await Promise.all([
      db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, activePlan.id) }),
      db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, activePlan.id) }),
      db.query.sessionScheduleOverrides.findMany({ where: eq(schema.sessionScheduleOverrides.planId, activePlan.id) }),
      db.query.reconciliationMatches.findMany({
        where: and(eq(schema.reconciliationMatches.userId, userId), eq(schema.reconciliationMatches.planId, activePlan.id)),
      }),
      db.query.sessionLogs.findMany({ where: and(eq(schema.sessionLogs.userId, userId), eq(schema.sessionLogs.planId, activePlan.id)) }),
    ])
    const { planned } = buildReconcilePlanned(sessionRows, overrideRows, moveRows, { start: from, end: today })
    planStart = activePlan.startDate
    plannedForPace = planned.map((p) => ({ date: p.sessionDate, type: p.type }))
    if (planned.length > 0) {
      const doneKeys = new Set<string>()
      const knownKeys = new Set<string>()
      for (const m of matchRows) {
        knownKeys.add(m.sessionKey)
        if (m.primaryWorkoutId && m.status !== 'unmatched') doneKeys.add(m.sessionKey)
      }
      for (const l of logRows) {
        const key = `${l.sessionKey}_${l.weekNumber}`
        knownKeys.add(key)
        if (l.completed) doneKeys.add(key)
      }
      const lite = planned.map((p) => ({ sessionId: p.sessionId, weekNumber: p.weekNumber, sessionDate: p.sessionDate, type: p.type }))
      plan = {
        window: planDone(lite, doneKeys, knownKeys, sportsByDay, today, from),
        last4w: planDone(lite, doneKeys, knownKeys, sportsByDay, today, addIso(today, -27)),
      }
      if (plan.window.planned === 0) plan = null
    }
  }

  // Per-week averages compare like with like: with a plan, only the days from the plan's first week on.
  const spanFrom = plannedForPace && planStart && mondayOfIso(planStart) > from ? mondayOfIso(planStart) : from
  const perWeek = sessionsPerWeek(actList, plannedForPace, spanFrom, today)

  return {
    from,
    to: today,
    today,
    days: dayList,
    streak: streaks(trainedDays, today),
    // The weekday rhythm follows the picked window (4w really is 4w); the 84-day floor is for the heatmap and plan numbers.
    typicalWeek: typicalWeek(actList, addIso(today, -(requestedDays - 1)), today),
    perWeek,
    perWeekSpan: { from: spanFrom, to: today, weeks: Math.round(((diffDays(spanFrom, today) + 1) / 7) * 10) / 10, hasPlan: plannedForPace !== null },
    activeDays: windowDays.length,
    longestBreak: brk ? { ...brk, reason } : null,
    plan,
  }
}
