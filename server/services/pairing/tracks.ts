import { useDb } from '../../db/client'
import { loadCredentials } from '../durability/store'
import { loadGarminStreamFields } from '../garmin/activityStreams'
import { getActivityStreams, IntervalsIcuApiError, type IntervalsIcuCredentials } from '../sync/intervalsIcu'
import type { Track } from '~~/shared/pairing'
import type { PairingRow } from './start'

/**
 * GPS tracks for pairing. A track is read server-side, compared, and dropped:
 * coordinates are never stored or returned (docs/plans/activity-pairing.md).
 * Null = no usable GPS (no latlng stream, latitude-only latlng, 404/422).
 * 429 propagates so the run can stop and report it.
 */

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Streams in either shape (intervals array of {type,data,data2}, or Garmin field object) → a Track. */
export function trackFromStreams(startMs: number, raw: unknown): Track | null {
  let time: unknown
  let lat: Array<number | null> = []
  let lng: Array<number | null> = []

  if (Array.isArray(raw)) {
    for (const s of raw as Array<{ type?: string; data?: unknown; data2?: unknown }>) {
      if (s?.type === 'time' && Array.isArray(s.data)) time = s.data
      // intervals ships latlng as data (lat) + data2 (lng); without data2 there is no usable GPS.
      if (s?.type === 'latlng' && Array.isArray(s.data) && Array.isArray(s.data2) && s.data2.length === s.data.length) {
        lat = (s.data as unknown[]).map(num)
        lng = (s.data2 as unknown[]).map(num)
      }
    }
  } else if (raw && typeof raw === 'object') {
    const f = raw as Record<string, unknown>
    time = f.time
    if (Array.isArray(f.latlng)) {
      for (const p of f.latlng as unknown[]) {
        lat.push(Array.isArray(p) ? num(p[0]) : null)
        lng.push(Array.isArray(p) ? num(p[1]) : null)
      }
    }
  }
  if (!Array.isArray(time) || !lat.length) return null
  const t = (time as unknown[]).map((v) => num(v) ?? Number.NaN)
  return { startMs, time: t, lat, lng }
}

/** Per-run loader: credentials once per user, tracks memoized per workout. */
export function createTrackLoader() {
  const creds = new Map<string, Promise<IntervalsIcuCredentials | null>>()
  const tracks = new Map<number, Promise<Track | null>>()

  function credsFor(userId: string) {
    let c = creds.get(userId)
    if (!c) {
      c = loadCredentials(useDb(), userId)
      creds.set(userId, c)
    }
    return c
  }

  async function fetchTrack(row: PairingRow): Promise<Track | null> {
    if (row.source === 'garmin') {
      const fields = await loadGarminStreamFields(row.userId, row.externalId, ['time', 'latlng'])
      return fields ? trackFromStreams(row.startMs, fields) : null
    }
    if (!row.hasLatlng) return null
    const c = await credsFor(row.userId)
    if (!c) return null
    try {
      return trackFromStreams(row.startMs, await getActivityStreams(c, row.externalId))
    } catch (err) {
      if (err instanceof IntervalsIcuApiError && (err.status === 404 || err.status === 422)) return null
      throw err
    }
  }

  return {
    load(row: PairingRow): Promise<Track | null> {
      let p = tracks.get(row.id)
      if (!p) {
        p = fetchTrack(row)
        tracks.set(row.id, p)
        // A failed fetch (429) must not stay cached as a poisoned promise.
        p.catch(() => tracks.delete(row.id))
      }
      return p
    },
  }
}
