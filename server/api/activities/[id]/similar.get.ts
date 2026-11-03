import { and, desc, eq, ne } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'
import { userLiveWorkouts } from '../../../utils/workouts'
import { decryptSecret } from '../../../utils/crypto'
import type { Activity } from '../../../services/sync/normalize'
import { compareRoutes, distanceWithinTolerance } from '../../../services/replay/similarity'
import { getGarminRouteSignature, getRouteSignature, mapLimited } from '../../../services/replay/routes'
import type { IntervalsIcuCredentials } from '../../../services/sync/intervalsIcu'

/**
 * GET /api/activities/:id/similar — ghost candidates for the replay picker.
 *
 *  - `sameRoute`: previous activities whose GPS route matches this one
 *    (start/end ≤150 m, distance ±10 %, ≥70 % grid overlap — see
 *    services/replay/similarity.ts). Geometry comes from intervals.icu's /map,
 *    or the stored FIT file for Garmin rows, and route signatures are cached
 *    in memory, so the first open of a route costs a few GETs / file parses
 *    and later opens are instant.
 *  - `recent`: the most recent same-sport activities (any route), for an
 *    "any activity" ghost — e.g. trainer rides or track sessions.
 */

const MAX_ROUTE_CANDIDATES = 60
const MAX_RECENT = 30
const CONCURRENCY = 4

type Candidate = {
  externalId: string
  title: string
  date: string
  distanceM: number | null
  durationSec: number | null
  movingTimeSec: number | null
  avgPower: number | null
  avgHr: number | null
  paceSecondsPerKm: number | null
  isTrainer: boolean
}

type SameRouteCandidate = Candidate & {
  overlap: number
  startDistM: number
  endDistM: number
}

function toCandidate(a: Activity): Candidate {
  return {
    externalId: a.externalId,
    title: a.title,
    date: a.date,
    distanceM: a.distanceM,
    durationSec: a.durationSec,
    movingTimeSec: a.movingTimeSec,
    avgPower: a.avgPower,
    avgHr: a.avgHr,
    paceSecondsPerKm: a.paceSecondsPerKm,
    isTrainer: !!a.isTrainer,
  }
}

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const externalId = getRouterParam(event, 'id')
  if (!externalId) throw createError({ statusCode: 400, statusMessage: 'Missing id' })

  const db = useDb()
  const row = await db.query.intervalsIcuWorkouts.findFirst({
    where: and(userLiveWorkouts(user.id), eq(schema.intervalsIcuWorkouts.externalId, externalId)),
  })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Activity not found' })
  const target = row.payload as unknown as Activity

  const rows = await db.query.intervalsIcuWorkouts.findMany({
    where: and(
      userLiveWorkouts(user.id),
      eq(schema.intervalsIcuWorkouts.sportType, target.sport),
      ne(schema.intervalsIcuWorkouts.externalId, externalId),
    ),
    orderBy: [desc(schema.intervalsIcuWorkouts.workoutDate)],
    limit: 400,
    columns: { payload: true, source: true },
  })
  const sourceOf = new Map<string, string>([[externalId, row.source]])
  const others = rows
    .map((r) => {
      const a = r.payload as unknown as Activity
      if (a?.externalId) sourceOf.set(a.externalId, r.source)
      return a
    })
    .filter((a) => a && a.externalId && (a.durationSec ?? 0) > 0)

  const recent = others.slice(0, MAX_RECENT).map(toCandidate)

  // Route matching needs GPS: skip indoor targets entirely.
  const routeEligible = !target.isTrainer && (target.distanceM ?? 0) > 0
  const prefiltered = routeEligible
    ? others
        .filter((a) => !a.isTrainer && distanceWithinTolerance(target.distanceM, a.distanceM))
        .slice(0, MAX_ROUTE_CANDIDATES)
    : []

  let sameRoute: SameRouteCandidate[] = []
  let rateLimited = false
  let targetHasGps = false

  if (prefiltered.length > 0) {
    const config = await db.query.intervalsIcuConfig.findFirst({
      where: and(
        eq(schema.intervalsIcuConfig.userId, user.id),
        eq(schema.intervalsIcuConfig.connected, true),
      ),
    })
    const creds: IntervalsIcuCredentials | null =
      config?.athleteId && config.apiKeyEncrypted
        ? { athleteId: config.athleteId, apiKey: decryptSecret(config.apiKeyEncrypted) }
        : null
    // Garmin rows read their own FIT file; intervals rows need the connection.
    const signatureOf = (id: string, distanceM: number | null) =>
      sourceOf.get(id) === 'garmin'
        ? getGarminRouteSignature(user.id, id, distanceM)
        : creds
          ? getRouteSignature(creds, id, distanceM)
          : Promise.resolve(null)
    let targetSig = null
    try {
      targetSig = await signatureOf(externalId, target.distanceM)
    } catch {
      targetSig = null
    }
    targetHasGps = targetSig !== null
    if (targetSig) {
      const res = await mapLimited(prefiltered, CONCURRENCY, async (a) => {
        const sig = await signatureOf(a.externalId, a.distanceM)
        return sig ? compareRoutes(targetSig, sig) : null
      })
      rateLimited = res.rateLimited
      sameRoute = prefiltered
        .map((a, i) => ({ a, cmp: res.results[i] }))
        .filter((x) => x.cmp?.match)
        .map(({ a, cmp }) => ({
          ...toCandidate(a),
          overlap: Math.round(cmp!.overlap * 100) / 100,
          startDistM: Math.round(cmp!.startDistM),
          endDistM: Math.round(cmp!.endDistM),
        }))
    }
  }

  return {
    sport: target.sport,
    targetHasGps,
    checked: prefiltered.length,
    rateLimited,
    sameRoute,
    recent,
  }
})
