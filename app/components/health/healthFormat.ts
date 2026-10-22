import type { MetricStatus } from '~~/shared/health'

export const fmtNum = (v: number | null | undefined, d = 0): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(d)

export const fmtSigned = (v: number | null | undefined, d = 0): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  const r = Number(v.toFixed(d))
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(d)}`
}

/** 25200 s -> "7h 00" */
export function fmtSleepH(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || sec <= 0) return '—'
  const h = Math.floor(sec / 3600)
  const m = Math.round((sec % 3600) / 60)
  return m === 60 ? `${h + 1}h 00` : `${h}h ${String(m).padStart(2, '0')}`
}

export function dateParts(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`)
  return {
    weekday: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    day: d.getUTCDate(),
    month: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
    monthLong: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    full: d.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
    short: d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
    isWeekend: d.getUTCDay() === 0 || d.getUTCDay() === 6,
  }
}

/** Status -> CSS colour token (theme aware). `lowerIsBetter` flips good/bad. */
export function statusColor(status: MetricStatus, lowerIsBetter = false): string {
  if (status === 'unknown') return 'var(--mute-2)'
  if (status === 'normal') return 'var(--mute)'
  const good = lowerIsBetter ? status === 'below' : status === 'above'
  return good ? 'var(--positive)' : 'var(--danger)'
}

export const SPORT_VAR: Record<string, string> = {
  swim: 'var(--sport-swim)',
  bike: 'var(--sport-bike)',
  run: 'var(--sport-run)',
  strength: 'var(--sport-strength)',
  ski: 'var(--sport-ski)',
  basketball: 'var(--sport-basketball)',
  climbing: 'var(--sport-climbing)',
  other: 'var(--sport-other)',
}

export const SPORT_LABEL: Record<string, string> = {
  swim: 'Swim', bike: 'Bike', run: 'Run', strength: 'Strength', ski: 'Ski', basketball: 'Basketball', climbing: 'Climbing', other: 'Other',
}
