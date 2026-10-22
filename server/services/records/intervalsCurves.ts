/**
 * intervals.icu best-effort curves (power + pace) for the PR wall.
 *
 *   GET /api/v1/athlete/{id}/power-curves?type=Ride&curves=all,r.2026-01-01.2026-10-06,…
 *   GET /api/v1/athlete/{id}/pace-curves?type=Run|Swim&curves=…
 *
 * Verified against the live API (2026-10): `curves` takes a comma list of
 * `all`, `1y`, or explicit ranges `r.<from>.<to>` (YYYY-MM-DD). The response
 * is `{ list: Curve[], activities: { [id]: {...} } }`; a range with no data is
 * simply omitted from `list`. Power curves index by `secs` (values = watts),
 * pace curves by `distance` in metres (values = elapsed seconds). Each point
 * carries the source `activity_id` (intervals' "i123…" id, same as our
 * `external_id`).
 *
 * Kept separate from sync/intervalsIcu.ts (which doesn't export its request
 * helper) — this is a tiny read-only client with the same auth scheme.
 */
import { IntervalsIcuApiError, type IntervalsIcuCredentials } from '../sync/intervalsIcu'

const BASE_URL = 'https://intervals.icu/api/v1'

export type CurveActivity = {
  id: string
  name?: string | null
  start_date_local?: string | null
  distance?: number | null
  moving_time?: number | null
}

export type PowerCurve = {
  id: string
  label?: string
  start_date_local?: string
  end_date_local?: string
  secs: number[]
  values: number[]
  activity_id?: string[]
}

export type PaceCurve = {
  id: string
  label?: string
  start_date_local?: string
  end_date_local?: string
  distance: number[]
  values: number[]
  activity_id?: string[]
}

export type CurveResponse<C> = {
  list: C[]
  activities: Record<string, CurveActivity>
}

async function getJson<T>(path: string, creds: IntervalsIcuCredentials): Promise<T> {
  const token = Buffer.from(`API_KEY:${creds.apiKey}`).toString('base64')
  let res: Response
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      headers: { Authorization: `Basic ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    })
  } catch (err) {
    throw new IntervalsIcuApiError('Network error reaching intervals.icu', undefined, err)
  }
  if (!res.ok) throw new IntervalsIcuApiError(`intervals.icu curves request failed (${res.status})`, res.status)
  return (await res.json()) as T
}

function normalize<C extends { id: string }>(raw: unknown): CurveResponse<C> {
  const r = (raw ?? {}) as { list?: unknown; activities?: unknown }
  return {
    list: Array.isArray(r.list) ? (r.list as C[]) : [],
    activities:
      r.activities && typeof r.activities === 'object'
        ? (r.activities as Record<string, CurveActivity>)
        : {},
  }
}

/** Curve id for an inclusive date range, as intervals.icu expects it. */
export function rangeCurveId(from: string, to: string): string {
  return `r.${from}.${to}`
}

export async function getPowerCurves(
  creds: IntervalsIcuCredentials,
  curves: string[],
  type = 'Ride',
): Promise<CurveResponse<PowerCurve>> {
  const qs = new URLSearchParams({ type, curves: curves.join(',') })
  const raw = await getJson<unknown>(`/athlete/${creds.athleteId}/power-curves?${qs.toString()}`, creds)
  return normalize<PowerCurve>(raw)
}

export async function getPaceCurves(
  creds: IntervalsIcuCredentials,
  curves: string[],
  type: 'Run' | 'Swim',
): Promise<CurveResponse<PaceCurve>> {
  const qs = new URLSearchParams({ type, curves: curves.join(',') })
  const raw = await getJson<unknown>(`/athlete/${creds.athleteId}/pace-curves?${qs.toString()}`, creds)
  return normalize<PaceCurve>(raw)
}

/** Power + time streams for one activity (for exact best-effort refinement). */
export async function getActivityPowerStream(
  creds: IntervalsIcuCredentials,
  externalId: string,
): Promise<{ watts: Array<number | null>; time: number[] } | null> {
  const raw = await getJson<unknown>(`/activity/${encodeURIComponent(externalId)}/streams?types=watts,time`, creds)
  if (!Array.isArray(raw)) return null
  const find = (t: string) => (raw as Array<{ type?: string; data?: unknown }>).find((s) => s.type === t)?.data
  const watts = find('watts')
  const time = find('time')
  if (!Array.isArray(watts) || !Array.isArray(time)) return null
  return { watts: watts as Array<number | null>, time: time as number[] }
}
