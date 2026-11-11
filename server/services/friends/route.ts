import { and, eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { liveWorkouts } from '../../utils/workouts'
import { loadCredentials } from '../durability/store'
import { loadGarminStreamFields } from '../garmin/activityStreams'
import { getActivityMap, IntervalsIcuApiError } from '../sync/intervalsIcu'
import { latlngsFromMap } from '../replay/routes'
import { routeShape, type LatLngPoint, type RouteShape } from '~~/shared/routeShape'

/**
 * Route art for the friends timeline. PRIVACY: OWNER ONLY. A route reveals
 * where someone starts and finishes (often home), and the friends rule is
 * that a friend never sees maps or GPS. So this only ever draws the viewer's
 * OWN activity (their own card, or their side of a session done together),
 * and returns a coordinate-free shape (shared/routeShape.ts), never lat/lng.
 */

const MAX = 1500
const cache = new Map<number, RouteShape | null>()

function remember(id: number, v: RouteShape | null) {
  cache.set(id, v)
  if (cache.size > MAX) cache.delete(cache.keys().next().value!)
}

export async function ownRouteShape(viewerId: string, workoutId: number): Promise<RouteShape | null> {
  const db = useDb()
  const w = await db.query.intervalsIcuWorkouts.findFirst({
    where: and(eq(schema.intervalsIcuWorkouts.id, workoutId), liveWorkouts()),
    columns: { userId: true, externalId: true, source: true },
  })
  // Same 404 for "not yours" and "doesn't exist".
  if (!w || w.userId !== viewerId) throw createError({ statusCode: 404, statusMessage: 'Activity not found' })
  if (cache.has(workoutId)) return cache.get(workoutId)!

  const latlngs = await loadOwnLatLngs(viewerId, w)
  if (latlngs === null) return null // not downloadable yet: don't cache
  const shape = routeShape(latlngs)
  remember(workoutId, shape)
  return shape
}

/**
 * The GPS track of one of the user's OWN activities: from the stored FIT file
 * for Garmin rows, else from intervals.icu's map. Null when it can't be read
 * yet (FIT not downloaded, no intervals credentials); [] when there is no GPS.
 * Server-side only: callers must never return these coordinates to a client.
 */
export async function loadOwnLatLngs(
  userId: string,
  w: { externalId: string; source: string },
): Promise<LatLngPoint[] | null> {
  if (w.source === 'garmin') {
    const fields = await loadGarminStreamFields(userId, w.externalId, ['latlng'])
    if (!fields) return null
    return (Array.isArray(fields.latlng) ? (fields.latlng as unknown[]) : [])
      .filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number')
      .map((p) => [p[0], p[1]])
  }
  const creds = await loadCredentials(useDb(), userId)
  if (!creds) return null
  try {
    return latlngsFromMap(await getActivityMap(creds, w.externalId))
  } catch (err) {
    if (err instanceof IntervalsIcuApiError && (err.status === 404 || err.status === 422)) return []
    throw err
  }
}
