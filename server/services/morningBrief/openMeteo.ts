import type { DayWeather, HourWeather } from './weather'

/**
 * Open-Meteo (https://open-meteo.com): forecast and place search, no API key.
 * The free endpoint is for non-commercial use; a paid plan uses the same API
 * on `customer-api.open-meteo.com` with `&apikey=` (OPEN_METEO_API_KEY).
 * Only a rounded lat/lon leaves the server, never who it belongs to.
 */

const TIMEOUT_MS = 8000
const cache = new Map<string, { at: number; day: DayWeather }>()
const TTL_MS = 60 * 60 * 1000

function base(host: 'api' | 'geocoding-api'): string {
  const key = process.env.OPEN_METEO_API_KEY
  if (host === 'api' && key) return 'https://customer-api.open-meteo.com'
  return `https://${host}.open-meteo.com`
}

async function getJson(url: string): Promise<unknown> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'TriPlan/1.0 (training app)' } })
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

/** "2026-11-08T07:14" → 7.23 (local hours). */
function hourOf(iso: unknown): number | null {
  if (typeof iso !== 'string') return null
  const m = /T(\d{2}):(\d{2})/.exec(iso)
  return m ? Number(m[1]) + Number(m[2]) / 60 : null
}

type ForecastJson = {
  hourly?: Record<string, unknown[]>
  daily?: { sunrise?: unknown[]; sunset?: unknown[] }
}

/** Parse the forecast for one local date. Exported for tests. */
export function parseForecast(json: ForecastJson, date: string): DayWeather {
  const h = json.hourly ?? {}
  const time = (h.time ?? []) as string[]
  const num = (k: string, i: number) => {
    const v = (h[k] ?? [])[i]
    return typeof v === 'number' && Number.isFinite(v) ? v : 0
  }
  const hours: HourWeather[] = []
  time.forEach((t, i) => {
    if (!t.startsWith(date)) return
    hours.push({
      hour: Number(t.slice(11, 13)),
      tempC: num('temperature_2m', i),
      feelsC: num('apparent_temperature', i),
      precipProb: num('precipitation_probability', i),
      precipMm: num('precipitation', i),
      code: num('weather_code', i),
      windKmh: num('wind_speed_10m', i),
      gustKmh: num('wind_gusts_10m', i),
    })
  })
  return { hours, sunrise: hourOf(json.daily?.sunrise?.[0]), sunset: hourOf(json.daily?.sunset?.[0]) }
}

/** Today's hourly forecast at (lat, lon) in the athlete's zone. Cached for an hour. */
export async function fetchDayWeather(lat: number, lon: number, tz: string, date: string): Promise<DayWeather> {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)},${tz},${date}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.day
  const params = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    hourly: 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m',
    daily: 'sunrise,sunset',
    timezone: tz,
    start_date: date,
    end_date: date,
    wind_speed_unit: 'kmh',
  })
  if (process.env.OPEN_METEO_API_KEY) params.set('apikey', process.env.OPEN_METEO_API_KEY)
  const day = parseForecast((await getJson(`${base('api')}/v1/forecast?${params}`)) as ForecastJson, date)
  cache.set(key, { at: Date.now(), day })
  if (cache.size > 500) cache.delete(cache.keys().next().value!)
  return day
}

export type PlaceHit = { label: string; lat: number; lon: number }

/** Town search for Settings ("Cluj" → Cluj-Napoca, Cluj County, Romania). */
export async function searchPlaces(q: string): Promise<PlaceHit[]> {
  const params = new URLSearchParams({ name: q, count: '6', language: 'en', format: 'json' })
  const json = (await getJson(`${base('geocoding-api')}/v1/search?${params}`)) as {
    results?: Array<{ name?: string; admin1?: string; country?: string; latitude?: number; longitude?: number }>
  }
  return (json.results ?? [])
    .filter((r) => typeof r.latitude === 'number' && typeof r.longitude === 'number' && r.name)
    .map((r) => ({
      label: [r.name, r.admin1 && r.admin1 !== r.name ? r.admin1 : null, r.country].filter(Boolean).join(', '),
      lat: Math.round(r.latitude! * 100) / 100,
      lon: Math.round(r.longitude! * 100) / 100,
    }))
}
