import { and, eq, gte } from 'drizzle-orm'
import { correctFitSummary } from '../track/apply'
import type { FitSummary } from '../sync/fitSummary'
import type { TrackFix } from '~~/shared/track/fix'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { localTodayIso } from '../../utils/date-tz'
import { fitHrSpeed, type HrSpeedModel, type HrSpeedPoint } from '~~/shared/workout/hrPace'

/**
 * Fit the athlete's HR → running speed line from recent run laps (FIT
 * summaries). Each lap's speed is grade-corrected with its run's GAP/pace
 * ratio, and recent laps weigh more (45-day half-life). Laps under 600 m or
 * 2:30, and implausible speeds, are dropped.
 */
const WINDOW_DAYS = 120
const HALF_LIFE_DAYS = 45

type Lap = { avgHr?: number | null; distanceM?: number | null; timerSec?: number | null }

export async function computeHrSpeedModel(userId: string, tz: string | null): Promise<HrSpeedModel | null> {
  const today = localTodayIso(tz)
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - WINDOW_DAYS * 864e5).toISOString().slice(0, 10)
  const rows = await useDb()
    .select({
      date: schema.intervalsIcuWorkouts.workoutDate,
      payload: schema.intervalsIcuWorkouts.payload,
      fit: schema.intervalsIcuWorkouts.fitSummary,
      trackFix: schema.intervalsIcuWorkouts.trackFix,
    })
    .from(schema.intervalsIcuWorkouts)
    .where(
      and(
        userLiveWorkouts(userId),
        eq(schema.intervalsIcuWorkouts.sportType, 'run'),
        gte(schema.intervalsIcuWorkouts.workoutDate, since),
      ),
    )

  const points: HrSpeedPoint[] = []
  const todayMs = Date.parse(`${today}T00:00:00Z`)
  for (const r of rows) {
    if (!r.date) continue
    const p = r.payload as { paceSecondsPerKm?: number | null; gradeAdjustedPaceSecondsPerKm?: number | null }
    const ratio =
      p.paceSecondsPerKm && p.gradeAdjustedPaceSecondsPerKm ? p.paceSecondsPerKm / p.gradeAdjustedPaceSecondsPerKm : 1
    const laps = (correctFitSummary(r.fit as unknown as FitSummary | null, r.trackFix as unknown as TrackFix | null) as { laps?: Lap[] | null } | null)?.laps
    if (!Array.isArray(laps)) continue
    const weight = 0.5 ** ((todayMs - Date.parse(`${r.date}T00:00:00Z`)) / 864e5 / HALF_LIFE_DAYS)
    for (const l of laps) {
      if (!l.avgHr || !l.distanceM || !l.timerSec || l.distanceM < 600 || l.timerSec < 150) continue
      const speed = (l.distanceM / l.timerSec) * ratio
      if (speed < 1.8 || speed > 6.5) continue
      points.push({ hr: l.avgHr, speed, weight })
    }
  }
  return fitHrSpeed(points, WINDOW_DAYS)
}
