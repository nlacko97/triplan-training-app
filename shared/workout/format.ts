/** Display helpers for the workout builder. Pure, shared by client and server. */

/** Seconds → `45s`, `12:30`, `1:05:00`. */
export function fmtClock(sec: number): string {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
  if (!m) return `${r}s`
  return `${m}:${String(r).padStart(2, '0')}`
}

/** Seconds → compact human duration: `45s`, `5m`, `5m30s`, `1h05m`. */
export function fmtDuration(sec: number): string {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  if (h) return `${h}h${String(m).padStart(2, '0')}m`
  if (m && r) return `${m}m${r}s`
  if (m) return `${m}m`
  return `${r}s`
}

/** Metres → `400 m`, `1.5 km`, `12.3 km`. */
export function fmtDistance(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`
  const km = m / 1000
  return `${km >= 10 ? km.toFixed(1) : km.toFixed(2).replace(/0$/, '')} km`
}

/** Seconds per unit → `4:30`. */
export function fmtPaceSecs(secs: number): string {
  const s = Math.round(secs)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export type PaceUnit = { label: string; metres: number }

export const PACE_UNITS: Record<string, PaceUnit> = {
  km: { label: '/km', metres: 1000 },
  mi: { label: '/mi', metres: 1609.34 },
  '100m': { label: '/100m', metres: 100 },
  '100y': { label: '/100y', metres: 91.44 },
  '250m': { label: '/250m', metres: 250 },
  '400m': { label: '/400m', metres: 400 },
  '500m': { label: '/500m', metres: 500 },
}

/** intervals' `pace_units` setting → our unit key. */
export function defaultPaceUnit(paceUnits: string | null | undefined): string {
  switch (paceUnits) {
    case 'MINS_MILE':
      return 'mi'
    case 'SECS_100M':
      return '100m'
    case 'SECS_100Y':
      return '100y'
    case 'SECS_500M':
      return '500m'
    case 'SECS_400M':
      return '400m'
    case 'SECS_250M':
      return '250m'
    default:
      return 'km'
  }
}

/** Speed (m/s) → pace string in the given unit, e.g. `4:30/km`. */
export function fmtSpeedAsPace(speed: number, unit: string): string {
  const u = PACE_UNITS[unit] ?? PACE_UNITS.km!
  if (!(speed > 0)) return '–'
  return `${fmtPaceSecs(u.metres / speed)}${u.label}`
}
