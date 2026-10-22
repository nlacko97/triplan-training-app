/**
 * View math for the Season river. The timeline is a day-indexed axis
 * (index 0 = season start); a view is a fractional `start` index and a `span`
 * in days. Pure functions — the River component owns the reactive state.
 */

export type SeasonView = { start: number; span: number }
export type ZoomLevel = 'season' | 'block' | 'week' | 'day'

export const MIN_SPAN = 2.5
/** Below this many px per day the bars aggregate to weeks. */
export const DAILY_MIN_PX = 7
/** At or above this many px per day the slots carry session labels. */
export const DAY_LABEL_PX = 110

export const LEVEL_SPAN: Record<Exclude<ZoomLevel, 'season'>, number> = {
  block: 42,
  week: 9,
  day: 3,
}

export function levelOf(span: number, total: number): ZoomLevel {
  if (span >= Math.min(total, 84) - 0.5) return 'season'
  if (span > 18) return 'block'
  if (span > 5) return 'week'
  return 'day'
}

export function clampView(v: SeasonView, total: number): SeasonView {
  const span = Math.min(Math.max(v.span, Math.min(MIN_SPAN, total)), total)
  const start = Math.min(Math.max(v.start, 0), Math.max(0, total - span))
  return { start, span }
}

/** Zoom by `factor` (<1 = in) keeping the day under `anchor` (fraction 0..1 of the plot) fixed. */
export function zoomAt(v: SeasonView, factor: number, anchor: number, total: number): SeasonView {
  const pivot = v.start + v.span * anchor
  const span = Math.min(Math.max(v.span * factor, Math.min(MIN_SPAN, total)), total)
  return clampView({ start: pivot - span * anchor, span }, total)
}

export function panBy(v: SeasonView, days: number, total: number): SeasonView {
  return clampView({ start: v.start + days, span: v.span }, total)
}

export function centerOn(v: SeasonView, index: number, span: number, total: number): SeasonView {
  return clampView({ start: index + 0.5 - span / 2, span }, total)
}

const DAY_MS = 86_400_000
export const isoToMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
export const dayIndex = (iso: string, startIso: string) =>
  Math.round((isoToMs(iso) - isoToMs(startIso)) / DAY_MS)
export const isoAt = (index: number, startIso: string) =>
  new Date(isoToMs(startIso) + Math.floor(index) * DAY_MS).toISOString().slice(0, 10)

/** "Nice" upper bound for an axis (1, 2, 2.5, 5 × 10^n). */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1
  const mag = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * mag >= v) return m * mag
  return 10 * mag
}

/** Path for a bar with rounded top corners and a square baseline. */
export function roundedTopBar(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0 || w <= 0) return ''
  const rr = Math.max(0, Math.min(r, w / 2, h))
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`
}

export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...opts })
}

export function fmtMinutes(min: number | null | undefined): string {
  if (!min || min <= 0) return '—'
  const h = Math.floor(Math.round(min) / 60)
  const m = Math.round(min) % 60
  if (h === 0) return `${m}m`
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}`
}

export type SeasonLayers = {
  phases: boolean
  races: boolean
  plan: boolean
  actual: boolean
  ctl: boolean
  atl: boolean
  tsb: boolean
  wellness: boolean
  markers: boolean
}

export type SeasonMetric = 'load' | 'time'

/** Inclusive day range selected for the side panel. */
export type SeasonSelection = { start: string; end: string }

/** Phase fills — same mapping as the plan page's PhaseStrip. */
export const PHASE_FILL: Record<string, string> = {
  base: 'var(--line)',
  build: 'var(--accent-soft)',
  peak: 'var(--ink)',
  taper: 'var(--mute-2)',
  race: 'var(--accent)',
  recovery: 'rgb(var(--c-positive-soft))',
}
export const PHASE_TEXT: Record<string, string> = {
  base: 'var(--ink)',
  build: 'var(--accent)',
  peak: 'var(--bg)',
  taper: 'var(--ink)',
  race: 'var(--bg)',
  recovery: 'var(--positive)',
}

export const HRV_FILL: Record<'low' | 'normal' | 'high', string> = {
  low: 'var(--warn)',
  normal: 'var(--mute-2)',
  high: 'var(--positive)',
}
export const HRV_LABEL: Record<'low' | 'normal' | 'high', string> = {
  low: 'HRV below normal',
  normal: 'HRV normal',
  high: 'HRV above normal',
}
