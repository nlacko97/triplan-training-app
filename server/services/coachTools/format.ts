/**
 * Output helpers for tool handlers. Tool results go straight into a model's
 * context, so they are formatted once here (paces as m:ss strings, rounded
 * numbers) and stripped of nulls and empty containers by `compact`.
 */

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function round(v: number | null | undefined, digits = 0): number | null {
  if (!isNum(v)) return null
  const f = 10 ** digits
  return Math.round(v * f) / f
}

/** 65 → "1:05"; 3725 → "1:02:05". */
export function clock(sec: number | null | undefined): string | null {
  if (!isNum(sec)) return null
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Seconds per km → "4:35/km". */
export function pacePerKm(secPerKm: number | null | undefined): string | null {
  return isNum(secPerKm) && secPerKm > 0 ? `${clock(secPerKm)}/km` : null
}

/** Seconds per 100 m → "1:52/100m". */
export function pacePer100(secPer100: number | null | undefined): string | null {
  return isNum(secPer100) && secPer100 > 0 ? `${clock(secPer100)}/100m` : null
}

/** Sport-aware pace from seconds per km: swim uses per 100 m. */
export function paceFor(sport: string, secPerKm: number | null | undefined): string | null {
  if (!isNum(secPerKm) || secPerKm <= 0) return null
  return sport === 'swim' ? pacePer100(secPerKm / 10) : pacePerKm(secPerKm)
}

export function km(m: number | null | undefined, digits = 1): number | null {
  return isNum(m) ? round(m / 1000, digits) : null
}

export function minutes(sec: number | null | undefined): number | null {
  return isNum(sec) ? Math.round(sec / 60) : null
}

/**
 * Drop null / undefined / NaN values, empty arrays and empty objects,
 * recursively. Keeps `false` and `0` (they carry meaning).
 */
export function compact<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => compact(v)) as T
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === null || v === undefined) continue
      if (typeof v === 'number' && !Number.isFinite(v)) continue
      const c = compact(v)
      if (Array.isArray(c) && c.length === 0) continue
      if (c && typeof c === 'object' && !Array.isArray(c) && Object.keys(c).length === 0) continue
      out[k] = c
    }
    return out as T
  }
  return value
}

/** Rough token count for a tool result (~4 chars per token for JSON). */
export function approxTokens(value: unknown): number {
  return Math.ceil(JSON.stringify(value).length / 4)
}

export function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

export function sd(xs: number[]): number | null {
  const m = mean(xs)
  if (m === null || xs.length < 2) return null
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1))
}

/** Monday (YYYY-MM-DD) of the ISO week containing `iso`. */
export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay()
  d.setUTCDate(d.getUTCDate() - (dow - 1))
  return d.toISOString().slice(0, 10)
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function weekday(iso: string): string {
  return DOW[new Date(`${iso}T00:00:00Z`).getUTCDay()]!
}

/** Trim long free text (activity descriptions, note bodies) for a list view. */
export function clip(text: string | null | undefined, max: number): string | null {
  if (!text) return null
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}
