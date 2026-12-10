import type { DayRef, MetricBand } from '~~/shared/health'
import { BAND_LABEL } from '~~/shared/healthBands'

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

/** Band -> CSS colour token (theme aware). Bands are already in the metric's good direction. */
export const BAND_COLOR: Record<MetricBand, string> = {
  high: 'var(--high)',
  good: 'var(--positive)',
  low: 'var(--warn)',
  warn: 'var(--danger)',
  unknown: 'var(--mute-2)',
}

/** Dot tooltip: band label + delta vs the 60-day baseline. */
export function bandTitle(ref: DayRef): string {
  if (ref.band === 'unknown' || ref.deltaPct === null) return BAND_LABEL.unknown
  return `${BAND_LABEL[ref.band]} · ${fmtSigned(ref.deltaPct, 1)}% vs 60-day baseline`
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

/**
 * One baseline dot for sleep: the score's band when the day has a score (it
 * already folds in duration), else the duration's. The title carries both
 * deltas vs the 60-day baseline.
 */
export function sleepSignal(day: { sleepScore: number | null; refs: { sleepSec: DayRef; sleepScore: DayRef } }): { band: MetricBand; title: string } {
  const score = day.sleepScore !== null ? day.refs.sleepScore : null
  const dur = day.refs.sleepSec
  const band = score && score.band !== 'unknown' ? score.band : dur.band
  const parts: string[] = []
  if (score?.deltaPct != null) parts.push(`score ${fmtSigned(score.deltaPct, 1)}%`)
  if (dur.deltaPct != null) parts.push(`duration ${fmtSigned(dur.deltaPct, 1)}%`)
  return { band, title: parts.length && band !== 'unknown' ? `${BAND_LABEL[band]} · ${parts.join(', ')} vs 60-day baseline` : BAND_LABEL.unknown }
}
