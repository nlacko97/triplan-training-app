import { isZip, unzipEntries } from '../../utils/unzip'

/**
 * Garmin Connect Personal API client.
 *
 * Auth: the athlete's Personal API key is exchanged for an access token
 * (valid 24 h, no refresh token — just exchange again). Tokens are cached in
 * memory per key, never persisted or logged.
 *
 * Range limits (from Garmin's OpenAPI spec): sleep, Body Battery, hydration
 * 31 days; stress, steps 28 days; daily summaries v2 1 year; HRV daily ranges
 * work for 1 year. Spec: developer.garmin.com/gc-developer-program/personal/swagger-docs/
 */

export const GARMIN_PERSONAL_BASE = 'https://personal.connectapi.garmin.com'
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token'
/** Refresh a little before the 24 h expiry. */
const TOKEN_TTL_MS = 23 * 60 * 60 * 1000
const MAX_RETRIES = 3

export class GarminApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message)
    this.name = 'GarminApiError'
  }
}

const tokenCache = new Map<string, { token: string; expires: number }>()

async function accessToken(apiKey: string, force = false): Promise<string> {
  const cached = tokenCache.get(apiKey)
  if (!force && cached && cached.expires > Date.now()) return cached.token
  const res = await fetch(GARMIN_PERSONAL_BASE + TOKEN_PATH, {
    method: 'POST',
    headers: { Authorization: `ApiKey ${apiKey}` },
    signal: AbortSignal.timeout(20_000),
  })
  if (res.status === 401 || res.status === 403) {
    throw new GarminApiError('Garmin rejected the API key (expired or deleted?)', res.status)
  }
  if (!res.ok) throw new GarminApiError(`Garmin token exchange failed (${res.status})`, res.status)
  // The endpoint answers text/plain with the bare token (sometimes JSON-quoted).
  const text = (await res.text()).trim()
  let token = text.replace(/^"|"$/g, '')
  if (text.startsWith('{')) {
    const j = JSON.parse(text) as Record<string, unknown>
    token = String(j.access_token ?? j.accessToken ?? j.token ?? '')
  }
  if (!token) throw new GarminApiError('Garmin token exchange returned no token')
  tokenCache.set(apiKey, { token, expires: Date.now() + TOKEN_TTL_MS })
  return token
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function request(apiKey: string, path: string, accept = 'application/json'): Promise<Response> {
  let forceToken = false
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken(apiKey, forceToken)
    let res: Response
    try {
      res = await fetch(GARMIN_PERSONAL_BASE + path, {
        headers: { Authorization: `Bearer ${token}`, Accept: accept },
        signal: AbortSignal.timeout(60_000),
      })
    } catch (err) {
      if (attempt < MAX_RETRIES) {
        await sleep(1000 * 2 ** attempt)
        continue
      }
      throw new GarminApiError(`Network error reaching Garmin: ${(err as Error).message}`)
    }
    if (res.status === 401 && !forceToken) {
      forceToken = true
      continue
    }
    if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
      const retryAfter = Number(res.headers.get('retry-after'))
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt)
      continue
    }
    return res
  }
}

/** GET JSON. 204 / empty body → null. */
export async function garminGet<T = unknown>(apiKey: string, path: string): Promise<T | null> {
  const res = await request(apiKey, path)
  if (res.status === 204 || res.status === 404) return null
  if (!res.ok) throw new GarminApiError(`Garmin ${path.split('?')[0]} → ${res.status}`, res.status)
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

/* ───────────────────────── typed endpoints ───────────────────────── */

export type GarminActivitySummary = Record<string, unknown> & {
  activityId: number
  startTimeLocal: string
  activityType?: { typeKey?: string; parentTypeId?: number }
}

/** Activities whose local start date is within [from, to], newest first. Includes multisport legs (with `parentId`). */
export async function listActivities(apiKey: string, from: string, to: string): Promise<GarminActivitySummary[]> {
  const out: GarminActivitySummary[] = []
  // The endpoint 500s erratically on large pages (limit ≥ 50 depending on the
  // activities in it); 20 is reliable. A 500 halves the page and retries.
  let size = 20
  for (let start = 0; start < 20_000; ) {
    let page: GarminActivitySummary[] | null
    try {
      page = await garminGet<GarminActivitySummary[]>(
        apiKey,
        `/activitylist-service/activities/search/activities?startDate=${from}&endDate=${to}&excludeChildren=false&start=${start}&limit=${size}`,
      )
    } catch (err) {
      if (err instanceof GarminApiError && err.status === 500 && size > 1) {
        size = Math.max(1, Math.floor(size / 2))
        continue
      }
      throw err
    }
    if (!page?.length) break
    out.push(...page)
    if (page.length < size) break
    start += page.length
  }
  return out
}

/** Original activity file (.fit unzipped). null when Garmin has no file. */
export async function downloadActivityFile(apiKey: string, activityId: string): Promise<Buffer | null> {
  const res = await request(apiKey, `/download-service/files/activity/${encodeURIComponent(activityId)}`, '*/*')
  if (res.status === 204 || res.status === 404) return null
  if (!res.ok) throw new GarminApiError(`Garmin file download → ${res.status}`, res.status)
  const buf = Buffer.from(await res.arrayBuffer())
  if (!isZip(buf)) return buf
  const fit = unzipEntries(buf).find((e) => e.name.toLowerCase().endsWith('.fit'))
  return fit?.data ?? null
}

export const garminDailySummaries = (k: string, from: string, to: string) =>
  garminGet<{ data?: Record<string, unknown>[] }>(k, `/usersummary-service/v2/dailysummaries?startDate=${from}&endDate=${to}`)
export const garminSleep = (k: string, from: string, to: string) =>
  garminGet<Record<string, unknown>[]>(k, `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${from}&endDate=${to}`)
export const garminHrv = (k: string, from: string, to: string) =>
  garminGet<{ hrvSummaries?: Record<string, unknown>[] }>(k, `/hrv-service/hrv/daily/${from}/${to}`)
export const garminBodyBattery = (k: string, from: string, to: string) =>
  garminGet<Record<string, unknown>[]>(k, `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${from}&endDate=${to}`)
export const garminWeight = (k: string, from: string, to: string) =>
  garminGet<{ dailyWeightSummaries?: Record<string, unknown>[] }>(k, `/weight-service/weight/range/${from}/${to}`)
export const garminHrZones = (k: string) =>
  garminGet<Record<string, unknown>[]>(k, '/biometric-service/heartRateZones/v2')
export const garminProfile = (k: string) =>
  garminGet<Record<string, unknown>>(k, '/userprofile-service/userprofile/settings')

/** Cheap credential check used on connect. Throws GarminApiError on a bad key. */
export async function testGarminKey(apiKey: string): Promise<{ timezone: string | null }> {
  const profile = await garminProfile(apiKey)
  return { timezone: typeof profile?.timeZone === 'string' ? profile.timeZone : null }
}
