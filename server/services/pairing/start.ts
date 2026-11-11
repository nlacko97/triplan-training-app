import { and, gte, inArray, lte, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { liveWorkouts } from '../../utils/workouts'

/**
 * Wall-clock start (UTC) of an activity, for pairing.
 *  - intervals rows: `raw.start_date` (an ISO string ending in Z);
 *  - Garmin-projected rows (`source = 'garmin'`, external id `g<id>`, raw null):
 *    `garmin_activities.summary.startTimeGMT`, "YYYY-MM-DD HH:MM:SS" in UTC.
 * Anything else has no usable start and is skipped.
 */

export type PairingRow = {
  id: number
  userId: string
  externalId: string
  source: 'intervals' | 'garmin'
  workoutDate: string
  title: string
  sport: string
  startMs: number
  elapsedSec: number
  /** Whether the upstream file has a latlng stream at all (saves fetches on pool swims, strength, trainer rides). */
  hasLatlng: boolean
}

/** Parse "2026-11-01T07:30:00Z" or "2026-11-01 07:30:00" (UTC) to epoch ms; null when unparseable. */
export function parseUtcStart(v: unknown): number | null {
  if (typeof v !== 'string' || !v.trim()) return null
  let s = v.trim().replace(' ', 'T')
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(s)) s += 'Z'
  const ms = Date.parse(s)
  return Number.isFinite(ms) ? ms : null
}

export function activityStartMs(row: {
  source: string
  raw: Record<string, unknown> | null
  garminStartGmt?: string | null
}): number | null {
  if (row.source === 'garmin') return parseUtcStart(row.garminStartGmt)
  return parseUtcStart(row.raw?.start_date)
}

const posNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

/** Live activities of `userIds` with `workout_date` in [from, to], with a usable start time. One query. */
export async function loadPairingRows(userIds: string[], fromDate: string, toDate: string): Promise<PairingRow[]> {
  if (!userIds.length) return []
  const w = schema.intervalsIcuWorkouts
  const g = schema.garminActivities
  const rows = await useDb()
    .select({
      id: w.id,
      userId: w.userId,
      externalId: w.externalId,
      source: w.source,
      workoutDate: w.workoutDate,
      payload: w.payload,
      raw: w.raw,
      garminStartGmt: sql<string | null>`${g.summary}->>'startTimeGMT'`,
    })
    .from(w)
    .leftJoin(
      g,
      and(
        sql`${w.source} = 'garmin'`,
        sql`${g.userId} = ${w.userId}`,
        sql`${g.garminActivityId} = substring(${w.externalId} from 2)`,
      ),
    )
    .where(and(liveWorkouts(), inArray(w.userId, userIds), gte(w.workoutDate, fromDate), lte(w.workoutDate, toDate)))

  const out: PairingRow[] = []
  for (const r of rows) {
    const startMs = activityStartMs({ source: r.source, raw: r.raw, garminStartGmt: r.garminStartGmt })
    const p = r.payload
    const elapsedSec = posNum(p.elapsedTimeSec) ?? posNum(p.movingTimeSec) ?? posNum(p.durationSec)
    if (startMs === null || !elapsedSec || !r.workoutDate) continue
    const streamTypes = r.raw?.stream_types
    out.push({
      id: r.id,
      userId: r.userId,
      externalId: r.externalId,
      source: r.source,
      workoutDate: r.workoutDate,
      title: typeof p.title === 'string' ? p.title : 'Workout',
      sport: typeof p.sport === 'string' ? p.sport : '',
      startMs,
      elapsedSec,
      // Garmin rows: the FIT file decides at load time. intervals rows: stream_types says.
      hasLatlng: r.source === 'garmin' ? true : Array.isArray(streamTypes) ? streamTypes.includes('latlng') : false,
    })
  }
  return out
}
