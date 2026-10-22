/**
 * intervals.icu API client — TypeScript port of v2's intervals-icu.js.
 *
 * Auth: HTTP Basic with username `API_KEY` and the user's API key as password.
 * No axios dep — uses Nitro's global fetch. Errors are normalized into
 * IntervalsIcuApiError so callers can branch on `status`.
 */

export type IntervalsIcuCredentials = {
  athleteId: string
  apiKey: string
}

export class IntervalsIcuApiError extends Error {
  readonly status?: number
  override cause?: unknown
  constructor(message: string, status?: number, cause?: unknown) {
    super(message)
    this.name = 'IntervalsIcuApiError'
    this.status = status
    this.cause = cause
  }
}

const BASE_URL = 'https://intervals.icu/api/v1'

function buildAuthHeader(apiKey: string) {
  const token = Buffer.from(`API_KEY:${apiKey}`).toString('base64')
  return `Basic ${token}`
}

async function request<T>(
  endpoint: string,
  creds: IntervalsIcuCredentials,
  init: RequestInit = {},
): Promise<T> {
  const url = `${BASE_URL}${endpoint}`
  let res: Response
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        Authorization: buildAuthHeader(creds.apiKey),
        Accept: 'application/json',
        ...(init.headers ?? {}),
      },
    })
  } catch (err) {
    throw new IntervalsIcuApiError('Network error reaching intervals.icu', undefined, err)
  }

  if (!res.ok) {
    let message = 'intervals.icu request failed'
    if (res.status === 401) message = 'Invalid intervals.icu API key or athlete ID'
    else if (res.status === 404) message = 'intervals.icu athlete not found'
    else if (res.status === 429) message = 'intervals.icu rate limit exceeded'
    else {
      try {
        const body = (await res.json()) as { error?: string }
        if (body?.error) message = body.error
      } catch {
        // ignore — keep default message
      }
    }
    throw new IntervalsIcuApiError(`${message} (${res.status})`, res.status)
  }

  // Some endpoints (DELETE) answer with an empty body.
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

export async function testConnection(creds: IntervalsIcuCredentials): Promise<{ ok: boolean; athlete?: IntervalsIcuAthlete }> {
  const athlete = await request<IntervalsIcuAthlete>(`/athlete/${creds.athleteId}`, creds)
  return { ok: athlete?.id === creds.athleteId, athlete }
}

export async function getAthlete(creds: IntervalsIcuCredentials): Promise<IntervalsIcuAthlete> {
  return request<IntervalsIcuAthlete>(`/athlete/${creds.athleteId}`, creds)
}

export async function getActivities(
  creds: IntervalsIcuCredentials,
  startDate: string,
  endDate: string,
): Promise<RawActivity[]> {
  const params = new URLSearchParams({ oldest: startDate, newest: endDate })
  return request<RawActivity[]>(
    `/athlete/${creds.athleteId}/activities?${params.toString()}`,
    creds,
  )
}

export async function getWellness(
  creds: IntervalsIcuCredentials,
  startDate: string,
  endDate: string,
): Promise<RawWellness[]> {
  const params = new URLSearchParams({ oldest: startDate, newest: endDate })
  return request<RawWellness[]>(
    `/athlete/${creds.athleteId}/wellness?${params.toString()}`,
    creds,
  )
}

export async function getActivity(creds: IntervalsIcuCredentials, activityId: string): Promise<RawActivity> {
  return request<RawActivity>(`/activity/${activityId}`, creds)
}

/** One calendar event (read-only GET). Carries `external_id`, `type`, `description`, `name`. */
export async function getEvent(
  creds: IntervalsIcuCredentials,
  eventId: number,
): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>(`/athlete/${creds.athleteId}/events/${eventId}`, creds)
}

/**
 * Create (or upsert) calendar events — planned workouts. Uses the bulk endpoint
 * so `upsert: true` can match existing events by `external_id` and update them
 * in place rather than duplicating on re-push. Returns the created/updated
 * events as intervals.icu echoes them back.
 */
export async function createEvents(
  creds: IntervalsIcuCredentials,
  events: unknown[],
  opts: { upsert?: boolean } = {},
): Promise<unknown> {
  const qs = opts.upsert ? '?upsert=true' : ''
  return request(`/athlete/${creds.athleteId}/events/bulk${qs}`, creds, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(events),
  })
}

/**
 * Delete calendar events by our `external_id` (only events this API key
 * created can match). Used when a pushed session is deleted.
 */
export async function deleteEventsByExternalId(
  creds: IntervalsIcuCredentials,
  externalIds: string[],
): Promise<unknown> {
  return request(`/athlete/${creds.athleteId}/events/bulk-delete`, creds, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(externalIds.map((external_id) => ({ external_id }))),
  })
}

/** A parsed intervals.icu workout (library workout or calendar event). */
export type IntervalsParsedWorkout = {
  id: number
  moving_time?: number | null
  distance?: number | null
  icu_training_load?: number | null
  workout_doc?: { steps?: unknown[] } | null
  [k: string]: unknown
}

/**
 * Let intervals.icu parse workout text without touching the calendar: create a
 * throwaway library folder, add the workout, read back its `workout_doc`, then
 * delete the folder (which deletes the workout too). Their API has no
 * stateless parse endpoint; `download-workout` needs an already-parsed doc.
 */
export async function parseWorkoutText(
  creds: IntervalsIcuCredentials,
  input: { type: string; description: string },
): Promise<IntervalsParsedWorkout> {
  const base = `/athlete/${creds.athleteId}`
  const folder = await request<{ id: number }>(`${base}/folders`, creds, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'TriPlan parse check (temporary)', type: 'FOLDER' }),
  })
  try {
    return await request<IntervalsParsedWorkout>(`${base}/workouts`, creds, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'TriPlan parse check', type: input.type, description: input.description, folder_id: folder.id }),
    })
  } finally {
    await request(`${base}/folders/${folder.id}`, creds, { method: 'DELETE' }).catch(() => undefined)
  }
}

export async function getActivityStreams(creds: IntervalsIcuCredentials, activityId: string): Promise<RawStreams> {
  return request<RawStreams>(`/activity/${activityId}/streams.json`, creds)
}

/**
 * Map geometry for an activity. Returns `{ bounds, latlngs: [[lat,lng],…],
 * route: { latlngs, route_id, name }, weather }`. This is the reliable source
 * of the route polyline — the `latlng` *stream* can come back latitude-only,
 * but `/map` carries the full track. API access isn't gated by the paid map
 * *display* feature.
 */
export type RawActivityMap = {
  bounds?: unknown
  latlngs?: unknown
  route?: { latlngs?: unknown; route_id?: number; name?: string } | null
}

export async function getActivityMap(
  creds: IntervalsIcuCredentials,
  activityId: string,
): Promise<RawActivityMap> {
  return request<RawActivityMap>(`/activity/${activityId}/map`, creds)
}

/**
 * Loose shapes — intervals.icu returns sparse objects whose keys vary by sport
 * and source app. We pick what we need at the normalize/display layer.
 */
export type IntervalsIcuAthlete = {
  id: string
  name?: string
  email?: string
  city?: string
  state?: string
  country?: string
  bio?: string
  icu_ftp?: number
  icu_resting_hr?: number
  threshold_pace?: number
  swim_threshold_pace?: number
  timezone?: string // IANA, e.g. 'Europe/Bucharest'
  [k: string]: unknown
}

export type RawActivity = Record<string, unknown> & {
  id: string
  type?: string
  name?: string
  start_date_local?: string
  start_date?: string
  moving_time?: number
  elapsed_time?: number
  distance?: number
  average_heartrate?: number
  max_heartrate?: number
  icu_training_load?: number
  icu_atl?: number
  icu_ctl?: number
  icu_tsb?: number
}

export type RawWellness = Record<string, unknown> & {
  id?: string
  date?: string
}

export type RawStreams = Record<string, unknown>
