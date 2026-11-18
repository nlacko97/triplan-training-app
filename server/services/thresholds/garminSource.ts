import { and, eq, gte, isNull, sql } from 'drizzle-orm'
import { correctFitSummary } from '../track/apply'
import type { TrackFix } from '~~/shared/track/fix'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { addDaysIso } from '../../utils/date-tz'
import { loadGarminStreamFields } from '../garmin/activityStreams'
import { garminExternalId } from '../garmin/normalize'
import { POWER_BEST_SECS, RUN_BEST_M, SWIM_BEST_M, type GarminBests } from '../garmin/bests'
import { lapsFromFit } from '../coachTools/reps'
import { groupLengths, restsFromStreams } from '../coachTools/swimSets'
import { detectWork } from '../replay/analysis'
import type { FitSummary } from '../sync/fitSummary'
import type { PaceCurve, PowerCurve, RawInterval } from './intervalsCurves'
import type { ThresholdSource } from './source'

/**
 * Threshold-detector data for Garmin-only athletes, from their own files:
 *  - curves: the per-activity bests the Garmin load pass stores (garmin/bests.ts)
 *  - intervals: the watch's laps (runs, work laps only, auto-laps rejected by
 *    the activity page's detector) and pool-swim reps from the lengths
 *  - HR streams: the stored FIT file
 */
export function garminThresholdSource(userId: string, today: string): ThresholdSource {
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  const A = schema.garminActivities

  async function bests(days: number, sport: 'bike' | 'run' | 'swim') {
    const from = addDaysIso(today, -(days - 1))
    const [rows, live] = await Promise.all([
      db
        .select({ gid: A.garminActivityId, bests: sql<GarminBests | null>`${A.computed}->'bests'` })
        .from(A)
        .where(
          and(
            eq(A.userId, userId),
            isNull(A.deletedAt),
            gte(A.activityDate, from),
            sql`${A.computed}->>'sport' = ${sport}`,
            sql`${A.computed}->>'duplicateOf' is null`,
          ),
        ),
      db
        .select({ externalId: W.externalId })
        .from(W)
        .where(and(userLiveWorkouts(userId), gte(W.workoutDate, from))),
    ])
    const ids = new Set(live.map((r) => r.externalId))
    return rows
      .map((r) => ({ id: garminExternalId(r.gid), b: r.bests }))
      .filter((r) => ids.has(r.id) && r.b)
  }

  function curve(acts: { id: string; values: Record<string, number> | undefined }[], xs: number[], better: 'higher' | 'lower') {
    const out = { xs: [] as number[], values: [] as number[], ids: [] as (string | null)[] }
    for (const x of xs) {
      let best: { v: number; id: string } | null = null
      for (const a of acts) {
        const v = a.values?.[String(x)]
        if (v !== undefined && (!best || (better === 'higher' ? v > best.v : v < best.v))) best = { v, id: a.id }
      }
      if (best) {
        out.xs.push(x)
        out.values.push(best.v)
        out.ids.push(best.id)
      }
    }
    return out.xs.length ? out : null
  }

  async function fitOf(externalId: string) {
    const [row] = await db
      .select({ fit: W.fitSummary, sport: W.sportType, trackFix: W.trackFix })
      .from(W)
      .where(and(userLiveWorkouts(userId), eq(W.externalId, externalId)))
      .limit(1)
    // Track runs: lap distances from laps counted on the oval.
    const fit = correctFitSummary((row?.fit as FitSummary | null | undefined) ?? null, row?.trackFix as unknown as TrackFix | null)
    return fit?.status === 'ok' ? { fit, sport: row!.sport } : null
  }

  return {
    kind: 'garmin',

    async powerCurve(days): Promise<PowerCurve | null> {
      const acts = (await bests(days, 'bike')).map((r) => ({ id: r.id, values: r.b!.power }))
      const c = curve(acts, POWER_BEST_SECS, 'higher')
      return c && { secs: c.xs, values: c.values, activityIds: c.ids }
    },

    async paceCurve(type, days): Promise<PaceCurve | null> {
      const sport = type === 'Run' ? 'run' : 'swim'
      const acts = (await bests(days, sport)).map((r) => ({ id: r.id, values: r.b!.pace }))
      const c = curve(acts, sport === 'run' ? RUN_BEST_M : SWIM_BEST_M, 'lower')
      return c && { distanceM: c.xs, timeSec: c.values, activityIds: c.ids, startIndex: null, endIndex: null }
    },

    async intervals(externalId): Promise<RawInterval[]> {
      const row = await fitOf(externalId)
      if (!row) return []
      if (row.sport === 'swim' && row.fit.swim?.lengths.length) {
        const pool = row.fit.swim.poolLengthM ?? 25
        const s = await loadGarminStreamFields(userId, externalId, ['time', 'distance'])
        const time = s?.time as number[] | undefined
        const dist = s?.distance as Array<number | null> | undefined
        const rests =
          time && dist ? restsFromStreams(time, dist.map((d) => d ?? 0), pool) : new Map<number, number>()
        // Every rep counts, drills included, as in intervals.icu's interval list.
        return groupLengths(row.fit.swim.lengths, rests).map((g) => ({ type: 'WORK', distance: g.lengths.length * pool, moving_time: g.lengths.reduce((a, l) => a + l.sec, 0) }))
      }
      if (row.sport === 'run' && row.fit.laps?.length) {
        const laps = lapsFromFit(row.fit.laps)
        const det = detectWork(laps, 'run')
        if (!det.structured) return []
        return det.work.map((i) => ({ type: 'WORK', distance: laps[i]!.distanceM, moving_time: laps[i]!.end - laps[i]!.start }))
      }
      return []
    },

    async hrStreams(externalId) {
      const s = await loadGarminStreamFields(userId, externalId, ['time', 'heartrate', 'velocity_smooth'])
      const hr = (s?.heartrate as Array<number | null> | undefined)?.map((v) => v ?? NaN)
      if (!s || !hr || hr.length < 60) return null
      const time = s.time as number[]
      const vel = (s.velocity_smooth as Array<number | null> | undefined)?.map((v) => v ?? NaN) ?? null
      return { time, heartrate: hr, velocity: vel && vel.length === hr.length ? vel : null }
    },
  }
}
