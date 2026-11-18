import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'
import { getActivityStreams, getActivityMap, type RawActivityMap } from '../../../services/sync/intervalsIcu'
import { decryptSecret } from '../../../utils/crypto'
import type { AthleteMetricsInput } from '~~/shared/schemas/metrics'
import { integrateDistance, monotone } from '../../../services/replay/align'
import { fetchRawIntervals, parseIntervalLaps, lapsFromSplits } from '../../../services/replay/routes'
import { computeMaxima, computePeaks, computeSplits, timeInPaceZones, timeInHrZones, MOVING_MIN_MPS, MOVING_MIN_MPS_SWIM } from '../../../services/replay/analysis'
import { deriveHrZones, derivePaceZones } from '~~/shared/schemas/zones'
import type { StreamsResponse } from '../../../services/replay/types'
import { liveWorkouts } from '../../../utils/workouts'
import type { Activity } from '../../../services/sync/normalize'
import { garminStreamFields, loadGarminActivityStreams } from '../../../services/garmin/activityStreams'
import { GARMIN_EXTERNAL_PREFIX } from '../../../services/garmin/normalize'
import { correctDistanceStream, type TrackFix } from '~~/shared/track/fix'
import { correctReplayLaps, correctVelocity } from '../../../services/track/apply'

function toNumArray(val: unknown): number[] | null {
  if (!Array.isArray(val) || val.length < 5) return null
  return (val as unknown[]).map((v) =>
    typeof v === 'number' && Number.isFinite(v) ? v : 0,
  )
}

function validFix(la: unknown, lo: unknown): [number, number] | null {
  if (
    typeof la === 'number' &&
    typeof lo === 'number' &&
    Number.isFinite(la) &&
    Number.isFinite(lo) &&
    !(la === 0 && lo === 0) &&
    Math.abs(la) <= 90 &&
    Math.abs(lo) <= 180
  ) {
    return [la, lo]
  }
  return null
}

/**
 * intervals.icu `latlng` stream → array of [lat, lng] fixes aligned to the raw
 * sample indices (invalid / (0,0) fixes become null so they don't drag the
 * route across the null island). Handles both shapes intervals.icu emits: an
 * array of `[lat, lng]` pairs, or a flat alternating `[lat, lng, lat, lng, …]`
 * number array.
 *
 * `sampleCount` is the activity's per-sample stream length. A flat numeric
 * `latlng` whose length matches it is one-value-per-sample (latitude only, no
 * longitude — a partial/stripped GPS export) and is rejected; a usable flat
 * stream is ~2× the sample count (interleaved lat/lng). Degenerate paths with
 * no real two-dimensional movement are also rejected so we never draw a fake
 * diagonal. Returns null when there's no usable GPS.
 */
function toLatLng(val: unknown, sampleCount: number): ([number, number] | null)[] | null {
  if (!Array.isArray(val) || val.length < 10) return null
  const arr = val as unknown[]
  let out: ([number, number] | null)[]
  if (Array.isArray(arr[0])) {
    out = arr.map((p) => (Array.isArray(p) ? validFix(p[0], p[1]) : null))
  } else {
    // Flat numeric stream — only usable when it interleaves lat & lng (≈ 2×
    // the sample count). One value per sample means longitude is missing.
    if (arr.length < sampleCount * 1.8) return null
    out = []
    for (let i = 0; i + 1 < arr.length; i += 2) out.push(validFix(arr[i], arr[i + 1]))
  }
  const valid = out.filter((p): p is [number, number] => p !== null)
  if (valid.length < 5) return null
  const lats = valid.map((p) => p[0])
  const lngs = valid.map((p) => p[1])
  const latSpan = Math.max(...lats) - Math.min(...lats)
  const lngSpan = Math.max(...lngs) - Math.min(...lngs)
  if (latSpan < 1e-4 || lngSpan < 1e-4) return null
  return out
}

function normPair(p: unknown): [number, number] | null {
  if (!Array.isArray(p) || p.length < 2) return null
  const la = Number(p[0])
  const lo = Number(p[1])
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null
  if (la < -90 || la > 90 || lo < -180 || lo > 180) return null
  if (la === 0 && lo === 0) return null
  return [la, lo]
}

/** Stride-pick a route polyline down to maxPoints, preserving first & last so
 *  the shape (and corners) survive. Better than averaging for geometry. */
function simplifyLatLng(pts: [number, number][], maxPoints: number): [number, number][] {
  if (pts.length <= maxPoints) return pts
  const out: [number, number][] = []
  for (let i = 0; i < maxPoints; i++) {
    const idx = i === maxPoints - 1 ? pts.length - 1 : Math.round((i * (pts.length - 1)) / (maxPoints - 1))
    out.push(pts[idx]!)
  }
  return out
}

/**
 * Build the route polyline from intervals.icu's `/activity/{id}/map` payload —
 * the authoritative GPS track. Prefers `latlngs`, falls back to `route.latlngs`.
 * Rejects degenerate (no real 2-D movement) tracks.
 */
function routeFromMap(map: RawActivityMap | null, maxPoints: number): [number, number][] | null {
  if (!map) return null
  const direct = Array.isArray(map.latlngs) ? map.latlngs : []
  const route = Array.isArray(map.route?.latlngs) ? (map.route!.latlngs as unknown[]) : []
  const nd = direct.map(normPair).filter((p): p is [number, number] => p !== null)
  const nr = route.map(normPair).filter((p): p is [number, number] => p !== null)
  const preferred = nd.length >= nr.length ? nd : nr
  if (preferred.length < 2) return null
  const lats = preferred.map((p) => p[0])
  const lngs = preferred.map((p) => p[1])
  if (Math.max(...lats) - Math.min(...lats) < 1e-4 || Math.max(...lngs) - Math.min(...lngs) < 1e-4) return null
  return simplifyLatLng(preferred, maxPoints)
}

/** Block-average a lat/lng track down to maxPoints, carrying the last valid
 *  fix across gaps so the index stays aligned with the other downsampled
 *  streams (and therefore with the shared hover scrub). */
function downsampleLatLng(arr: ([number, number] | null)[], maxPoints: number): [number, number][] {
  const n = arr.length
  const count = n <= maxPoints ? n : maxPoints
  const block = n / maxPoints
  const pts: [number, number][] = []
  let last: [number, number] | null = null
  for (let i = 0; i < count; i++) {
    const start = n <= maxPoints ? i : Math.floor(i * block)
    const end = n <= maxPoints ? i + 1 : Math.min(n, Math.floor((i + 1) * block))
    let la = 0, lo = 0, c = 0
    for (let j = start; j < end; j++) {
      const p = arr[j]
      if (p) { la += p[0]; lo += p[1]; c++ }
    }
    if (c > 0) {
      last = [la / c, lo / c]
      pts.push(last)
    } else if (last) {
      pts.push(last)
    }
  }
  return pts
}

function parseArrayFormat(arr: unknown[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const item of arr) {
    if (typeof item === 'object' && item !== null) {
      const s = item as Record<string, unknown>
      if (typeof s.type === 'string' && Array.isArray(s.data)) {
        // intervals.icu ships `latlng` as data (lat) + data2 (lng): zip them.
        if (Array.isArray(s.data2) && s.data2.length === s.data.length) {
          const lng = s.data2 as unknown[]
          out[s.type] = (s.data as unknown[]).map((v, i) => [v, lng[i]])
        } else {
          out[s.type] = s.data
        }
      }
    }
  }
  return out
}

function extractFields(raw: unknown): Record<string, unknown> {
  if (Array.isArray(raw)) return parseArrayFormat(raw)
  if (typeof raw !== 'object' || raw === null) return {}
  const r = raw as Record<string, unknown>
  for (const key of ['data', 'streams', 'activity_streams']) {
    if (Array.isArray(r[key])) return parseArrayFormat(r[key] as unknown[])
    if (typeof r[key] === 'object' && r[key] !== null) return r[key] as Record<string, unknown>
  }
  return r
}

function downsample(arr: number[], maxPoints: number): number[] {
  if (arr.length <= maxPoints) return arr
  const out: number[] = []
  const blockSize = arr.length / maxPoints
  for (let i = 0; i < maxPoints; i++) {
    const start = Math.floor(i * blockSize)
    const end = Math.min(arr.length, Math.floor((i + 1) * blockSize))
    let sum = 0
    for (let j = start; j < end; j++) sum += arr[j]!
    out.push(sum / (end - start))
  }
  return out
}

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const activityId = getRouterParam(event, 'id')
  if (!activityId) throw createError({ statusCode: 400, statusMessage: 'Missing id' })

  const db = useDb()
  // Sport decides the moving-speed floor (pool drills crawl) and which peaks apply.
  const row = await db.query.intervalsIcuWorkouts.findFirst({
    columns: { payload: true, source: true, trackFix: true },
    where: and(
      eq(schema.intervalsIcuWorkouts.userId, user.id),
      eq(schema.intervalsIcuWorkouts.externalId, activityId),
      liveWorkouts(),
    ),
  })
  const sport = ((row?.payload as Activity | undefined)?.sport ?? 'other') as Activity['sport']

  let src: Record<string, unknown>
  let activityMap: RawActivityMap | null = null
  let rawIntervals: unknown = null
  if (row?.source === 'garmin') {
    // Garmin direct: the stored FIT file is the stream source (no map / intervals laps).
    const streams = await loadGarminActivityStreams(user.id, activityId.slice(GARMIN_EXTERNAL_PREFIX.length))
    if (!streams) throw createError({ statusCode: 422, statusMessage: 'No activity file for this activity yet' })
    src = garminStreamFields(streams)
  } else {
    const config = await db.query.intervalsIcuConfig.findFirst({
      where: and(
        eq(schema.intervalsIcuConfig.userId, user.id),
        eq(schema.intervalsIcuConfig.connected, true),
      ),
    })
    if (!config?.athleteId || !config.apiKeyEncrypted) {
      throw createError({ statusCode: 400, statusMessage: 'intervals.icu not connected' })
    }

    const apiKey = decryptSecret(config.apiKeyEncrypted)
    const creds = { athleteId: config.athleteId, apiKey }

    let rawStreams: unknown
    try {
      // Fetch streams + map together. The map call is best-effort — a missing or
      // failed map must not break the (more important) stream charts.
      // Intervals (replay laps) are best-effort too.
      const [streams, map, intervals] = await Promise.all([
        getActivityStreams(creds, activityId),
        getActivityMap(creds, activityId).catch(() => null),
        fetchRawIntervals(creds, activityId),
      ])
      rawStreams = streams
      activityMap = map
      rawIntervals = intervals
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unknown error'
      throw createError({ statusCode: 502, statusMessage: `Stream fetch failed: ${msg}` })
    }
    src = extractFields(rawStreams)
  }

  const wattsRaw = toNumArray(src.watts ?? src.power ?? src.session_watts)
  const hrRaw = toNumArray(src.heartrate ?? src.hr ?? src.heart_rate)
  const altRaw = toNumArray(src.altitude ?? src.elevation ?? src.alt)
  const cadRaw = toNumArray(src.cadence ?? src.cad)
  let velRaw = toNumArray(src.velocity_smooth ?? src.velocity ?? src.speed)
  const timeRaw = toNumArray(src.time ?? src.secs)
  let distRaw = toNumArray(src.distance ?? src.dist)
  // Track runs: laps counted on the oval × the lane, not the watch's GPS distance.
  const trackFix = (row?.trackFix as unknown as TrackFix | null) ?? null
  if (distRaw && trackFix?.status === 'corrected') {
    const fixed = correctDistanceStream(trackFix, monotone(distRaw))
    if (velRaw && velRaw.length === distRaw.length) velRaw = correctVelocity(velRaw, monotone(distRaw), fixed)
    distRaw = fixed
  }

  const dataLength = Math.max(
    timeRaw?.length ?? 0,
    wattsRaw?.length ?? 0,
    hrRaw?.length ?? 0,
    altRaw?.length ?? 0,
    cadRaw?.length ?? 0,
    velRaw?.length ?? 0,
  )
  if (dataLength < 5) {
    throw createError({ statusCode: 422, statusMessage: 'No usable stream data for this activity' })
  }

  const latlngRaw = toLatLng(src.latlng ?? src.lat_lng ?? src.position ?? src.gps, dataLength)

  const resolvedTime: number[] = timeRaw ?? Array.from({ length: dataLength }, (_, i) => i)
  const sampleRate =
    resolvedTime.length > 1
      ? (resolvedTime[resolvedTime.length - 1]! - resolvedTime[0]!) / (resolvedTime.length - 1)
      : 1
  const totalSeconds = resolvedTime[resolvedTime.length - 1]! - resolvedTime[0]!

  const metricsRow = await db.query.athleteMetrics.findFirst({
    where: eq(schema.athleteMetrics.userId, user.id),
  })
  const metrics = (metricsRow?.payload ?? {}) as AthleteMetricsInput

  const minSpeed = sport === 'swim' ? MOVING_MIN_MPS_SWIM : MOVING_MIN_MPS

  // Cumulative distance for splits, peaks and replay/ghost alignment: the
  // recorded stream when present and plausible, else integrated from velocity.
  const distFull =
    distRaw && distRaw[distRaw.length - 1]! > 0
      ? monotone(distRaw)
      : velRaw
        ? integrateDistance(velRaw, resolvedTime)
        : null

  // Distance splits (moving pace) from full-resolution data before downsampling.
  const { splits, splitDistM } = computeSplits(
    {
      time: resolvedTime,
      distance: distFull,
      velocity: velRaw,
      heartrate: hrRaw,
      power: wattsRaw,
      cadence: cadRaw,
      altitude: altRaw,
    },
    minSpeed,
  )
  const peaks = computePeaks(sport, resolvedTime, wattsRaw, distFull)
  const maxima = computeMaxima({ power: wattsRaw, cadence: cadRaw, velocity: velRaw })
  // Run pace zones from the app's threshold (the same five zones Settings shows),
  // not intervals.icu's seven.
  const paceBands = sport === 'run' ? derivePaceZones(metrics.thresholdPacePerKmSeconds ?? null) : null
  const paceZones =
    paceBands && velRaw
      ? (() => {
          const secs = timeInPaceZones(resolvedTime, velRaw, paceBands, minSpeed)
          return paceBands.map((b, i) => ({
            name: b.name,
            low: b.low,
            high: Number.isFinite(b.high) ? b.high : null,
            secs: secs[i] ?? 0,
          }))
        })()
      : null
  const hrBands = deriveHrZones(metrics.maxHr ?? null, metrics)
  const hrZones =
    hrBands && hrRaw && hrRaw.some((h) => h > 0)
      ? (() => {
          const secs = timeInHrZones(resolvedTime, hrRaw, velRaw, hrBands, minSpeed)
          return hrBands.map((b, k) => ({ name: b.name, low: b.low, high: Number.isFinite(b.high) ? b.high : null, secs: secs[k] ?? 0 }))
        })()
      : null

  // Laps for replay: intervals.icu's detected/edited intervals when present,
  // else the computed splits.
  const intervalLaps = correctReplayLaps(parseIntervalLaps(rawIntervals, resolvedTime[0] ?? 0), trackFix, resolvedTime[0] ?? 0)
  const laps = intervalLaps.length > 0 ? intervalLaps : lapsFromSplits(splits)

  const MAX_POINTS = 1200
  const ds = (arr: number[] | null) => (arr ? downsample(arr, MAX_POINTS) : null)

  // Route polyline: prefer the authoritative /map track, fall back to the
  // (sometimes lat-only) latlng stream.
  const routeLatLng =
    routeFromMap(activityMap, MAX_POINTS) ?? (latlngRaw ? downsampleLatLng(latlngRaw, MAX_POINTS) : null)

  const body: StreamsResponse = {
    sampleRate,
    totalSeconds,
    time: ds(resolvedTime)!,
    power: ds(wattsRaw),
    heartrate: ds(hrRaw),
    altitude: ds(altRaw),
    cadence: ds(cadRaw),
    velocity: ds(velRaw),
    distance: distFull ? downsample(distFull, MAX_POINTS) : null,
    latlng: routeLatLng,
    laps,
    splits,
    splitDistM,
    peaks,
    maxima,
    paceZones,
    hrZones,
    zones: {
      ftp: metrics.ftpWatts ?? null,
      maxHr: metrics.maxHr ?? null,
      thresholdPace: metrics.thresholdPacePerKmSeconds ?? null,
    },
  }
  return body
})
