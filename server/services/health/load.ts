import { and, asc, eq, gte } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { addDaysIso, localTodayIso } from '../../utils/date-tz'
import type { Wellness, Activity } from '../sync/normalize'
import { buildDayRecords, buildDense, type ActivityLike, type WellnessLike } from './days'
import type { HealthDay } from '../../../shared/health'

/** Whole-history day records (oldest first) + the athlete's "today". */
export async function loadHealthDays(userId: string): Promise<{ today: string; days: HealthDay[] }> {
  const db = useDb()
  const cfg = await db.query.intervalsIcuConfig.findFirst({
    where: eq(schema.intervalsIcuConfig.userId, userId),
    columns: { timezone: true },
  })
  const today = localTodayIso(cfg?.timezone)
  const wRows = await db.query.intervalsIcuWellness.findMany({
    where: eq(schema.intervalsIcuWellness.userId, userId),
    orderBy: [asc(schema.intervalsIcuWellness.entryDate)],
  })
  const wellness = wRows.map((r) => r.payload as unknown as Wellness).filter((w) => w?.date) as WellnessLike[]
  if (wellness.length === 0) return { today, days: [] }
  const first = wellness.reduce((m, w) => (w.date < m ? w.date : m), wellness[0]!.date)
  const aRows = await db.query.intervalsIcuWorkouts.findMany({
    where: and(userLiveWorkouts(userId), gte(schema.intervalsIcuWorkouts.workoutDate, addDaysIso(first, 0))),
    columns: { externalId: true, payload: true },
    orderBy: [asc(schema.intervalsIcuWorkouts.workoutDate)],
  })
  const acts: ActivityLike[] = aRows.map((r) => {
    const a = r.payload as unknown as Activity
    return {
      externalId: r.externalId,
      date: a.date,
      sport: a.sport,
      title: a.title,
      durationSec: a.durationSec,
      trainingLoad: a.trainingLoad,
    }
  })
  return { today, days: buildDayRecords(buildDense(wellness, acts, today)) }
}
