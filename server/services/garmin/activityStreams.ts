import { and, eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { activityStreams, parseFitStreams, poolDistance, type FitStreams } from './streams'
import { GARMIN_EXTERNAL_PREFIX } from './normalize'

/**
 * Streams for the activity page of a Garmin-direct activity, read from the
 * stored FIT file (garmin_fit_files). Multisport legs use the parent's race
 * file, cut to the leg's window. Null when the file isn't downloaded yet.
 */
export async function loadGarminActivityStreams(userId: string, garminActivityId: string): Promise<FitStreams | null> {
  const db = useDb()
  const A = schema.garminActivities
  const [row] = await db
    .select({ summary: A.summary })
    .from(A)
    .where(and(eq(A.userId, userId), eq(A.garminActivityId, garminActivityId)))
    .limit(1)
  if (!row) return null
  const fileId = row.summary.parentId != null ? String(row.summary.parentId) : garminActivityId
  const F = schema.garminFitFiles
  const [file] = await db
    .select({ fit: F.fit })
    .from(F)
    .where(and(eq(F.userId, userId), eq(F.garminActivityId, fileId)))
    .limit(1)
  if (!file) return null
  try {
    return activityStreams(await parseFitStreams(file.fit), row.summary)
  } catch {
    return null
  }
}

const hasValues = (a: Array<number | null> | undefined) => !!a && a.some((v) => v !== null)

/**
 * FIT streams → the intervals.icu stream field names streams.get.ts reads
 * (`watts`, `heartrate`, `velocity_smooth`, `latlng` as [lat, lng] pairs, …).
 * Channels the device didn't record are left out; pool swims get a distance
 * stream from their lengths.
 */
export function garminStreamFields(s: FitStreams): Record<string, unknown> {
  const out: Record<string, unknown> = { time: s.time }
  const pool = poolDistance(s)
  if (hasValues(s.power)) out.watts = s.power
  if (hasValues(s.hr)) out.heartrate = s.hr
  if (hasValues(s.altitude)) out.altitude = s.altitude
  if (hasValues(s.cadence)) out.cadence = s.cadence
  if (hasValues(s.speed)) out.velocity_smooth = s.speed
  if (hasValues(s.distance)) out.distance = s.distance
  else if (pool) out.distance = pool
  if (hasValues(s.lat) && hasValues(s.lng)) out.latlng = s.lat.map((la, i) => [la, s.lng[i] ?? null])
  return out
}

/**
 * Streams of a projected Garmin activity (`intervals_icu_workouts` row with
 * source 'garmin', external id `g<activityId>`) in intervals' stream field
 * names, optionally limited to `types`. Null when not a Garmin id or no file.
 */
export async function loadGarminStreamFields(
  userId: string,
  externalId: string,
  types?: string[],
): Promise<Record<string, unknown> | null> {
  if (!externalId.startsWith(GARMIN_EXTERNAL_PREFIX)) return null
  const streams = await loadGarminActivityStreams(userId, externalId.slice(GARMIN_EXTERNAL_PREFIX.length))
  if (!streams) return null
  const fields = garminStreamFields(streams)
  if (!types?.length) return fields
  return Object.fromEntries(Object.entries(fields).filter(([k]) => types.includes(k)))
}
