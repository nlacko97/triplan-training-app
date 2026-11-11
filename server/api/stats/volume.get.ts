import { z } from 'zod'
import { and, gte, lte, asc } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { loadActivePlanSessions } from '../../services/plan/effective'
import { loadPerMinute } from '../../services/season/build'
import {
  addDaysIso,
  buildVolume,
  compareShiftDays,
  currentPeriod,
  effectiveMetric,
  plannedVolume,
  VOLUME_COMPARES,
  VOLUME_METRICS,
  VOLUME_RANGES,
  VOLUME_SPORTS,
} from '../../services/insights/volume'
import type { Activity } from '../../services/sync/normalize'

/**
 * Training-volume chart: time / load (stacked by sport) or distance for one
 * sport, over a range, with an optional comparison period. The bucket holding
 * today is flagged `partial` and carries the plan's total for that bucket.
 * Pure bucketing lives in services/insights/volume.ts.
 */
const querySchema = z.object({
  metric: z.enum(VOLUME_METRICS).default('time'),
  sport: z.enum(VOLUME_SPORTS).default('all'),
  range: z.enum(VOLUME_RANGES).default('3m'),
  compare: z.enum(VOLUME_COMPARES).default('none'),
})

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid query' })
  const { sport, range, compare } = parsed.data
  const metric = effectiveMetric(parsed.data.metric, sport)

  const db = useDb()
  const todayIso = await loadAthleteToday(user.id, db)
  const period = currentPeriod(range, todayIso)
  const shift = compareShiftDays(compare, period)
  const earliest = shift === null ? period.start : addDaysIso(period.start, -shift)
  const W = schema.intervalsIcuWorkouts
  const [rows, active] = await Promise.all([
    db.query.intervalsIcuWorkouts.findMany({
      where: and(userLiveWorkouts(user.id), gte(W.workoutDate, earliest), lte(W.workoutDate, todayIso)),
      orderBy: [asc(W.workoutDate)],
    }),
    loadActivePlanSessions(user.id),
  ])
  const activities = rows.map((r) => r.payload as unknown as Activity).map((a) => ({
    externalId: a.externalId,
    date: a.date,
    sport: a.sport,
    durationSec: a.durationSec ?? null,
    distanceM: a.distanceM ?? null,
    trainingLoad: a.trainingLoad ?? null,
  }))

  // The plan's total for the bucket holding today (a Monday-week, or today).
  const bucketFrom = period.granularity === 'weekly' ? addDaysIso(period.start, Math.floor((Date.parse(todayIso) - Date.parse(period.start)) / 86_400_000 / 7) * 7) : todayIso
  const bucketTo = period.granularity === 'weekly' ? addDaysIso(bucketFrom, 6) : todayIso
  const plannedCurrent = plannedVolume(active.sessions, {
    from: bucketFrom,
    to: bucketTo,
    metric,
    sport,
    loadPerMin: loadPerMinute(activities, todayIso),
  })

  return buildVolume({ activities, metric, sport, range, compare, todayIso, plannedCurrent })
})
