/**
 * Today's weather, reduced to what an athlete acts on: a one-line summary,
 * the best daylight window for an outdoor session of a given length, and
 * flags (heat, ice, rain, wind, storms). Pure, so it is unit-tested; the
 * fetch lives in openMeteo.ts.
 */

export type HourWeather = {
  /** Local hour of day, 0–23. */
  hour: number
  tempC: number
  feelsC: number
  /** 0–100. */
  precipProb: number
  precipMm: number
  /** WMO weather code. */
  code: number
  windKmh: number
  gustKmh: number
}

export type DayWeather = {
  hours: HourWeather[]
  /** Local hours, e.g. 7.25 for 07:15. Null when unknown (falls back to 07–19). */
  sunrise: number | null
  sunset: number | null
}

export type WeatherFlagKind = 'storm' | 'heat' | 'ice' | 'rain' | 'wind' | 'dark'

export type WeatherFlag = { kind: WeatherFlagKind; text: string }

export type WeatherSummary = {
  /** "3–11°C · showers from 16:00 · light wind" */
  line: string
  /** Best window for an outdoor session, or null when nothing outdoor is planned. */
  window: { from: number; to: number; text: string } | null
  /** Most important first. */
  flags: WeatherFlag[]
}

/** Flag order: what changes the day most comes first. */
const FLAG_RANK: Record<WeatherFlagKind, number> = { storm: 0, heat: 1, ice: 2, rain: 3, wind: 4, dark: 5 }

export function hh(h: number): string {
  return `${String(Math.floor(h) % 24).padStart(2, '0')}:00`
}

const isStorm = (code: number) => code >= 95
const isSnow = (code: number) => (code >= 71 && code <= 77) || code === 85 || code === 86

function daylight(day: DayWeather, fromHour: number): HourWeather[] {
  const start = Math.max(fromHour, Math.ceil(day.sunrise ?? 7))
  const end = Math.floor(day.sunset ?? 19) // last hour that starts before sunset
  return day.hours.filter((h) => h.hour >= start && h.hour < end)
}

/** Lower is better. Rain and storms dominate; then heat, cold and wind. */
export function hourPenalty(h: HourWeather): number {
  let p = h.precipProb * 0.6 + h.precipMm * 25
  if (isStorm(h.code)) p += 200
  if (h.windKmh > 20) p += (h.windKmh - 20) * 1.5
  if (h.gustKmh > 45) p += (h.gustKmh - 45) * 1.5
  if (h.feelsC > 25) p += (h.feelsC - 25) * 5
  if (h.feelsC < 3) p += (3 - h.feelsC) * 3
  return p
}

/** "8–14°C", "−3 to 8°C", "−5 to −1°C", "4°C" (a range dash next to a minus sign misreads). */
export function tempRange(lo: number, hi: number): string {
  const f = (n: number) => (n < 0 ? `−${Math.abs(n)}` : String(n))
  if (lo === hi) return `${f(lo)}°C`
  return lo < 0 ? `${f(lo)} to ${f(hi)}°C` : `${lo}–${hi}°C`
}

function windowText(hours: HourWeather[]): string {
  const lo = Math.round(Math.min(...hours.map((h) => h.tempC)))
  const hi = Math.round(Math.max(...hours.map((h) => h.tempC)))
  const temp = tempRange(lo, hi)
  const wet = Math.max(...hours.map((h) => h.precipProb))
  const sky = wet >= 50 ? 'rain likely' : wet >= 25 ? 'chance of a shower' : 'dry'
  return `${temp}, ${sky}`
}

/**
 * Best start for `durationMin` of outdoor work between now and sunset:
 * the lowest summed penalty; ties go to the earlier start.
 */
export function bestWindow(day: DayWeather, durationMin: number, fromHour = 0): WeatherSummary['window'] {
  const hours = daylight(day, fromHour)
  const len = Math.max(1, Math.ceil(durationMin / 60))
  if (!hours.length) return null
  if (hours.length <= len) return { from: hours[0]!.hour, to: hours.at(-1)!.hour + 1, text: windowText(hours) }
  let best = 0
  let bestScore = Infinity
  for (let i = 0; i + len <= hours.length; i++) {
    const slice = hours.slice(i, i + len)
    // Contiguous hours only (the forecast has no gaps, but be safe).
    if (slice.at(-1)!.hour - slice[0]!.hour !== len - 1) continue
    const score = slice.reduce((s, h) => s + hourPenalty(h), 0)
    if (score < bestScore - 1e-9) {
      bestScore = score
      best = i
    }
  }
  const slice = hours.slice(best, best + len)
  return { from: slice[0]!.hour, to: slice.at(-1)!.hour + 1, text: windowText(slice) }
}

function wetPhrase(hours: HourWeather[]): string {
  const first = hours.find((h) => h.precipProb >= 50)
  if (first) {
    const allDay = hours.filter((h) => h.precipProb >= 50).length >= hours.length * 0.75
    if (allDay) return hours.some((h) => isSnow(h.code)) ? 'snow most of the day' : 'rain most of the day'
    return `${hours.some((h) => h.precipProb >= 50 && isSnow(h.code)) ? 'snow' : 'rain'} likely from ${hh(first.hour)}`
  }
  if (hours.some((h) => h.precipProb >= 25)) return 'chance of a shower'
  return 'dry'
}

function windPhrase(hours: HourWeather[]): string | null {
  const w = Math.max(...hours.map((h) => h.windKmh))
  const g = Math.max(...hours.map((h) => h.gustKmh))
  if (w >= 30 || g >= 50) return `windy, gusts to ${Math.round(g)} km/h`
  if (w >= 18) return `breezy, ${Math.round(w)} km/h`
  return null
}

/**
 * @param outdoorMin length of today's outdoor session(s), or null when nothing
 *   outdoor is planned (pool swim, trainer, rest): then no window, and only
 *   flags that matter for a commute-free day (storms) are kept.
 * @param fromHour don't suggest a window that has already passed.
 */
export function summarizeWeather(day: DayWeather, outdoorMin: number | null, fromHour = 0): WeatherSummary {
  const light = daylight(day, 0)
  const span = light.length ? light : day.hours
  if (!span.length) return { line: 'No forecast', window: null, flags: [] }

  const lo = Math.round(Math.min(...span.map((h) => h.tempC)))
  const hi = Math.round(Math.max(...span.map((h) => h.tempC)))
  const parts = [tempRange(lo, hi), wetPhrase(span)]
  const wind = windPhrase(span)
  if (wind) parts.push(wind)
  const line = parts.join(' · ')

  const window = outdoorMin && outdoorMin > 0 ? bestWindow(day, outdoorMin, fromHour) : null
  // Judge the session's own hours when there is one, else what is left of the day.
  const judged = window
    ? day.hours.filter((h) => h.hour >= window.from && h.hour < window.to)
    : day.hours.filter((h) => h.hour >= fromHour)

  const flags: WeatherFlag[] = []
  const storm = judged.find((h) => isStorm(h.code))
  if (storm) flags.push({ kind: 'storm', text: `Thunderstorms possible around ${hh(storm.hour)}. Stay off exposed roads and out of open water.` })

  if (outdoorMin) {
    const hot = judged.reduce<HourWeather | null>((m, h) => (!m || h.feelsC > m.feelsC ? h : m), null)
    if (hot && hot.feelsC >= 27) {
      flags.push({ kind: 'heat', text: `Hot: feels like ${Math.round(hot.feelsC)}°C by ${hh(hot.hour)}. Go early, drink to a plan and add salt.` })
    }
    const frozen = judged.filter((h) => h.tempC <= 1)
    if (frozen.length) {
      const coldest = Math.round(Math.min(...frozen.map((h) => h.tempC)))
      flags.push({
        kind: 'ice',
        text: `Near freezing (${tempRange(coldest, coldest)}) ${window ? 'in your window' : 'later today'}: watch for ice on shaded roads and bridges.`,
      })
    }
    const wet = judged.filter((h) => h.precipProb >= 60).length
    if (wet >= Math.ceil(judged.length / 2) && judged.length) {
      flags.push({ kind: 'rain', text: 'Rain even in the best window: the trainer or treadmill is a fair swap today.' })
    }
    const gust = Math.max(0, ...judged.map((h) => h.gustKmh))
    const steady = Math.max(0, ...judged.map((h) => h.windKmh))
    if (gust >= 50 || steady >= 32) {
      flags.push({ kind: 'wind', text: `Strong wind (gusts to ${Math.round(gust)} km/h): ride by power, not speed, and keep the deep wheels at home.` })
    }
    // Outdoor work that can't fit in daylight.
    if (day.sunrise !== null && day.sunset !== null && outdoorMin / 60 > day.sunset - Math.max(day.sunrise, fromHour)) {
      flags.push({ kind: 'dark', text: `Sunset is at ${clock(day.sunset)}: take lights.` })
    }
  }
  flags.sort((a, b) => FLAG_RANK[a.kind] - FLAG_RANK[b.kind])
  return { line, window, flags }
}

function clock(h: number): string {
  const m = Math.round((h % 1) * 60)
  return `${String(Math.floor(h)).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}
