/**
 * Server-side route geometry + lap fetching for replay/ghost. Talks to
 * intervals.icu (read-only GETs), or reads the stored FIT file for Garmin
 * rows, and keeps a small in-memory cache of route signatures — an
 * activity's GPS track never changes, so a signature computed once is good
 * for the life of the process.
 */
import {
  getActivityMap,
  IntervalsIcuApiError,
  type IntervalsIcuCredentials,
  type RawActivityMap,
} from '../sync/intervalsIcu'
import { loadGarminStreamFields } from '../garmin/activityStreams'
import { buildSignature, type LatLng, type RouteSignature } from './similarity'
import type { LapStats, ReplayLap, Split } from './types'

// ── GPS from the /map payload ─────────────────────────────────────────────
function normPair(p: unknown): LatLng | null {
  if (!Array.isArray(p) || p.length < 2) return null
  const la = Number(p[0])
  const lo = Number(p[1])
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null
  if (la < -90 || la > 90 || lo < -180 || lo > 180) return null
  if (la === 0 && lo === 0) return null
  return [la, lo]
}

export function latlngsFromMap(map: RawActivityMap | null): LatLng[] {
  if (!map) return []
  const direct = Array.isArray(map.latlngs) ? (map.latlngs as unknown[]) : []
  const route = Array.isArray(map.route?.latlngs) ? (map.route!.latlngs as unknown[]) : []
  const nd = direct.map(normPair).filter((p): p is LatLng => p !== null)
  const nr = route.map(normPair).filter((p): p is LatLng => p !== null)
  return nd.length >= nr.length ? nd : nr
}

// ── Signature cache (LRU-ish: Map preserves insertion order) ──────────────
const MAX_CACHE = 4000
const sigCache = new Map<string, RouteSignature | null>()

function cacheGet(key: string): RouteSignature | null | undefined {
  if (!sigCache.has(key)) return undefined
  const v = sigCache.get(key)!
  sigCache.delete(key)
  sigCache.set(key, v)
  return v
}

function cacheSet(key: string, v: RouteSignature | null) {
  sigCache.set(key, v)
  if (sigCache.size > MAX_CACHE) {
    const oldest = sigCache.keys().next().value
    if (oldest !== undefined) sigCache.delete(oldest)
  }
}

/**
 * Route signature for one activity — cached. Resolves null for activities
 * without GPS (also cached). Network/API errors propagate and are NOT cached.
 */
export async function getRouteSignature(
  creds: IntervalsIcuCredentials,
  externalId: string,
  distanceM: number | null,
): Promise<RouteSignature | null> {
  const key = `${creds.athleteId}:${externalId}`
  const hit = cacheGet(key)
  if (hit !== undefined) return hit
  let map: RawActivityMap | null = null
  try {
    map = await getActivityMap(creds, externalId)
  } catch (err) {
    // 404 → no map for this activity (indoor / manual). Anything else bubbles.
    if (err instanceof IntervalsIcuApiError && err.status === 404) map = null
    else throw err
  }
  const sig = buildSignature(latlngsFromMap(map), distanceM)
  cacheSet(key, sig)
  return sig
}

/**
 * Route signature of a Garmin-direct activity (source 'garmin') from its
 * stored FIT file — cached. Not cached while the file isn't downloaded yet.
 */
export async function getGarminRouteSignature(
  userId: string,
  externalId: string,
  distanceM: number | null,
): Promise<RouteSignature | null> {
  const key = `${userId}:${externalId}`
  const hit = cacheGet(key)
  if (hit !== undefined) return hit
  const fields = await loadGarminStreamFields(userId, externalId, ['latlng'])
  if (!fields) return null
  const raw = Array.isArray(fields.latlng) ? (fields.latlng as unknown[]) : []
  const sig = buildSignature(raw.map(normPair).filter((p): p is LatLng => p !== null), distanceM)
  cacheSet(key, sig)
  return sig
}

/** Run `fn` over `items` with at most `limit` in flight; stops early on a 429. */
export async function mapLimited<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<{ results: (R | undefined)[]; rateLimited: boolean }> {
  const results: (R | undefined)[] = new Array(items.length)
  let next = 0
  let rateLimited = false
  async function worker() {
    while (!rateLimited) {
      const i = next++
      if (i >= items.length) return
      try {
        results[i] = await fn(items[i]!)
      } catch (err) {
        if (err instanceof IntervalsIcuApiError && err.status === 429) rateLimited = true
        results[i] = undefined
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return { results, rateLimited }
}

// ── Laps / intervals ──────────────────────────────────────────────────────
export type { ReplayLap } from './types'

type RawInterval = {
  start_time?: unknown
  end_time?: unknown
  type?: unknown
  label?: unknown
  distance?: unknown
  moving_time?: unknown
  elapsed_time?: unknown
  average_watts?: unknown
  weighted_average_watts?: unknown
  average_heartrate?: unknown
  max_heartrate?: unknown
  gap?: unknown
  average_cadence?: unknown
  min_altitude?: unknown
  max_altitude?: unknown
  average_gradient?: unknown
}

function pos(v: unknown): number | null {
  const n = Number(v)
  return v !== null && v !== undefined && Number.isFinite(n) && n > 0 ? n : null
}

/** intervals.icu interval → moving-time stats (pace = distance ÷ moving time). */
function intervalStats(iv: RawInterval, s: number, e: number): LapStats {
  const dist = pos(iv.distance)
  const moving = pos(iv.moving_time)
  const elapsed = pos(iv.elapsed_time) ?? e - s
  const gap = pos(iv.gap)
  const speed = dist && moving ? dist / moving : null
  const grad = Number(iv.average_gradient)
  return {
    movingSec: moving !== null ? Math.round(moving) : null,
    elapsedSec: Math.round(elapsed),
    distanceM: dist !== null ? Math.round(dist) : null,
    avgPower: pos(iv.average_watts) !== null ? Math.round(pos(iv.average_watts)!) : null,
    np: pos(iv.weighted_average_watts) !== null ? Math.round(pos(iv.weighted_average_watts)!) : null,
    avgHr: pos(iv.average_heartrate) !== null ? Math.round(pos(iv.average_heartrate)!) : null,
    maxHr: pos(iv.max_heartrate) !== null ? Math.round(pos(iv.max_heartrate)!) : null,
    avgSpeed: speed,
    // intervals.icu's average_speed / gap are already over moving time.
    gapSpeed: gap,
    avgCadence: pos(iv.average_cadence) !== null ? Math.round(pos(iv.average_cadence)!) : null,
    elevDeltaM: dist && Number.isFinite(grad) && iv.average_gradient !== null ? Math.round(grad * dist) : null,
  }
}

/**
 * intervals.icu `/activity/{id}/intervals` → raw `icu_intervals` array.
 * Best-effort: resolves null on any error. Feed to `parseIntervalLaps`.
 */
export async function fetchRawIntervals(
  creds: IntervalsIcuCredentials,
  activityId: string,
): Promise<unknown> {
  try {
    const token = Buffer.from(`API_KEY:${creds.apiKey}`).toString('base64')
    const res = await fetch(`https://intervals.icu/api/v1/activity/${encodeURIComponent(activityId)}/intervals`, {
      headers: { Authorization: `Basic ${token}`, Accept: 'application/json' },
    })
    if (!res.ok) return null
    const body = (await res.json()) as { icu_intervals?: unknown }
    return body?.icu_intervals ?? null
  } catch {
    return null
  }
}

/**
 * Raw `icu_intervals` → laps. `start_time`/`end_time` are in time-stream
 * seconds; we shift them by the time stream's first value so they line up
 * with the playhead.
 */
export function parseIntervalLaps(raw: unknown, time0: number): ReplayLap[] {
  if (!Array.isArray(raw)) return []
  const laps: ReplayLap[] = []
  for (const iv of raw as RawInterval[]) {
    const s = Number(iv?.start_time)
    const e = Number(iv?.end_time)
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue
    const d = Number(iv?.distance)
    laps.push({
      start: Math.max(0, s - time0),
      end: Math.max(0, e - time0),
      type: typeof iv?.type === 'string' ? iv.type : 'WORK',
      label: typeof iv?.label === 'string' && iv.label.trim() ? iv.label.trim() : null,
      distanceM: Number.isFinite(d) && d > 0 ? d : null,
      source: 'intervals',
      stats: intervalStats(iv, s, e),
    })
  }
  laps.sort((a, b) => a.start - b.start)
  // A single interval spanning the whole activity carries no structure.
  return laps.length > 1 ? laps : []
}

/** Fallback laps from distance splits (which already carry their own time range + stats). */
export function lapsFromSplits(splits: Split[]): ReplayLap[] {
  const laps: ReplayLap[] = splits.map((s) => {
    const { start, end, ...rest } = s
    const stats: LapStats = { ...rest }
    delete (stats as Partial<Split>).n
    return { start, end, type: 'SPLIT', label: null, distanceM: s.distanceM, source: 'splits', stats }
  })
  return laps.length > 1 ? laps : []
}
