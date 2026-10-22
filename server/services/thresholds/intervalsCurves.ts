import type { IntervalsIcuCredentials } from '../sync/intervalsIcu'
import { IntervalsIcuApiError } from '../sync/intervalsIcu'

/**
 * Read-only intervals.icu client for the threshold detector: athlete power /
 * pace curves, per-activity pace curves, per-activity laps (`icu_intervals`)
 * and raw streams. Kept separate from the sync client because these calls are
 * only made by the nightly detection pass and are all GETs.
 *
 * Shapes observed on real data (2026-10):
 *  - power-curves: `{ list: [{ secs[], values[] (W), activity_id[], powerModels[] }] }`
 *  - pace-curves:  `{ list: [{ distance[] (m), values[] (s), activity_id[], paceModels[] }] }`
 *    NB: swim pace curves are unusable (100 m in 64 s for a 1:52 swimmer), so
 *    CSS is derived from pool laps instead.
 *  - activity pace-curve: same arrays plus `start_index[]` / `end_index[]`
 *    into the activity's stream, which lets us tell two separate efforts apart.
 *  - activity intervals: `{ icu_intervals: [...] }` (the list endpoint used by
 *    sync doesn't include them, so `raw.icu_intervals` is always absent).
 */

const BASE_URL = 'https://intervals.icu/api/v1'

async function get<T>(endpoint: string, creds: IntervalsIcuCredentials): Promise<T> {
  // intervals.icu rate-limits bursts (429); retry a few times with backoff.
  for (let attempt = 0; ; attempt++) {
    let res: Response
    try {
      res = await fetch(`${BASE_URL}${endpoint}`, {
        headers: {
          Authorization: `Basic ${Buffer.from(`API_KEY:${creds.apiKey}`).toString('base64')}`,
          Accept: 'application/json',
        },
      })
    } catch (err) {
      throw new IntervalsIcuApiError('Network error reaching intervals.icu', undefined, err)
    }
    if (res.ok) return (await res.json()) as T
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 700 * 2 ** attempt))
      continue
    }
    throw new IntervalsIcuApiError(`intervals.icu request failed (${res.status})`, res.status)
  }
}

export type PowerCurve = {
  secs: number[]
  values: number[]
  activityIds: (string | null)[]
}

export type PaceCurve = {
  distanceM: number[]
  timeSec: number[]
  activityIds: (string | null)[]
  /** Stream sample indices of each best effort — activity curves only. */
  startIndex: number[] | null
  endIndex: number[] | null
}

function numArr(v: unknown): number[] {
  return Array.isArray(v) ? v.map((x) => (typeof x === 'number' && Number.isFinite(x) ? x : NaN)) : []
}

function idArr(v: unknown, len: number): (string | null)[] {
  if (!Array.isArray(v)) return new Array(len).fill(null)
  return v.map((x) => (x === null || x === undefined ? null : String(x)))
}

function toPaceCurve(c: Record<string, unknown> | undefined): PaceCurve | null {
  if (!c) return null
  const distanceM = numArr(c.distance)
  const timeSec = numArr(c.values)
  if (!distanceM.length || distanceM.length !== timeSec.length) return null
  return {
    distanceM,
    timeSec,
    activityIds: idArr(c.activity_id, distanceM.length),
    startIndex: Array.isArray(c.start_index) ? numArr(c.start_index) : null,
    endIndex: Array.isArray(c.end_index) ? numArr(c.end_index) : null,
  }
}

/** Best power for each duration over the last `days` days (`curves=42d`). */
export async function getAthletePowerCurve(
  creds: IntervalsIcuCredentials,
  days = 42,
): Promise<PowerCurve | null> {
  const body = await get<{ list?: Record<string, unknown>[] }>(
    `/athlete/${creds.athleteId}/power-curves?type=Ride&curves=${days}d`,
    creds,
  )
  const c = body.list?.[0]
  if (!c) return null
  const secs = numArr(c.secs)
  const values = numArr(c.values)
  if (!secs.length || secs.length !== values.length) return null
  return { secs, values, activityIds: idArr(c.activity_id, secs.length) }
}

/** Best time for each distance over the last `days` days. */
export async function getAthletePaceCurve(
  creds: IntervalsIcuCredentials,
  type: 'Run' | 'Swim',
  days = 42,
): Promise<PaceCurve | null> {
  const body = await get<{ list?: Record<string, unknown>[] }>(
    `/athlete/${creds.athleteId}/pace-curves?type=${type}&curves=${days}d`,
    creds,
  )
  return toPaceCurve(body.list?.[0])
}

/** Best efforts inside a single activity (with stream indices). */
export async function getActivityPaceCurve(
  creds: IntervalsIcuCredentials,
  activityId: string,
): Promise<PaceCurve | null> {
  const body = await get<Record<string, unknown>>(`/activity/${activityId}/pace-curve.json`, creds)
  return toPaceCurve(body)
}

export type RawInterval = {
  type?: string | null
  distance?: number | null
  moving_time?: number | null
  elapsed_time?: number | null
  average_speed?: number | null
  gap?: number | null
  average_heartrate?: number | null
  max_heartrate?: number | null
  average_watts?: number | null
  start_index?: number | null
  start_time?: number | null
  [k: string]: unknown
}

export async function getActivityIntervals(
  creds: IntervalsIcuCredentials,
  activityId: string,
): Promise<RawInterval[]> {
  const body = await get<{ icu_intervals?: RawInterval[] }>(`/activity/${activityId}/intervals`, creds)
  return Array.isArray(body.icu_intervals) ? body.icu_intervals : []
}

export type HrStreams = { time: number[]; heartrate: number[]; velocity: number[] | null }

/** Time / HR / velocity streams for one activity (null when no HR). */
export async function getActivityHrStreams(
  creds: IntervalsIcuCredentials,
  activityId: string,
): Promise<HrStreams | null> {
  const body = await get<unknown>(`/activity/${activityId}/streams.json?types=time,heartrate,velocity_smooth`, creds)
  const fields: Record<string, number[]> = {}
  if (Array.isArray(body)) {
    for (const s of body as { type?: string; data?: unknown }[]) {
      if (typeof s?.type === 'string' && Array.isArray(s.data)) fields[s.type] = numArr(s.data)
    }
  }
  const hr = fields.heartrate
  if (!hr || hr.length < 60) return null
  const time = fields.time && fields.time.length === hr.length ? fields.time : hr.map((_, i) => i)
  const vel = fields.velocity_smooth && fields.velocity_smooth.length === hr.length ? fields.velocity_smooth : null
  return { time, heartrate: hr, velocity: vel }
}
