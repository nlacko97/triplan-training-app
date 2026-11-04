/**
 * Season Wrapped: formatting and the slide list. Slides are skipped when their
 * section is missing, so no slide is ever blank.
 */
import type { InjectionKey, Ref } from 'vue'
import type { WrappedData, WrappedSport } from '~~/shared/schemas/wrapped'

/** Logical story canvas, in px. Slides are laid out at this size and scaled to the screen. */
export const STORY_W = 1080
export const STORY_H = 1920
export const SQUARE = 1080

export type SlideKind =
  | 'intro'
  | 'totals'
  | 'split'
  | 'week'
  | 'longest'
  | 'mountains'
  | 'prs'
  | 'races'
  | 'rhythm'
  | 'fun'
  | 'story'
  | 'outro'

export type SlideCtx = {
  data: WrappedData
  firstName: string
  story: string | null
  /** Public pages link nowhere private and show a sign-up call to action. */
  publicView: boolean
}

export type SlideSpec = { kind: SlideKind; label: string }

export const SLIDE_LABEL: Record<SlideKind, string> = {
  intro: 'Intro',
  totals: 'The year in numbers',
  split: 'Where the hours went',
  week: 'The biggest week',
  longest: 'The longest days',
  mountains: 'Your fitness',
  prs: 'Personal records',
  races: 'Race days',
  rhythm: 'Consistency and rhythm',
  fun: 'In perspective',
  story: 'From your coach',
  outro: 'Share',
}

export function buildSlides(d: WrappedData, story: string | null): SlideSpec[] {
  const kinds: SlideKind[] = ['intro']
  if (d.totals) kinds.push('totals')
  if (d.totals && Object.keys(d.totals.bySport).length > 1) kinds.push('split')
  if (d.biggestWeek) kinds.push('week')
  if (d.longest) kinds.push('longest')
  if (d.fitness) kinds.push('mountains')
  if (d.prs?.length) kinds.push('prs')
  if (d.races?.length) kinds.push('races')
  if (d.consistency || d.rhythm) kinds.push('rhythm')
  if (d.fun?.length) kinds.push('fun')
  if (story) kinds.push('story')
  kinds.push('outro')
  return kinds.map((kind) => ({ kind, label: SLIDE_LABEL[kind] }))
}

export type WrappedHostCtx = { active: Ref<boolean>; exporting: boolean }
export const WRAPPED_HOST: InjectionKey<WrappedHostCtx> = Symbol('wrapped-host')

// ─── Numbers and dates ───────────────────────────────────────────────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const WEEKDAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('en-US')
}
export function fmtDec(n: number, digits = 1): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
/** "5 Apr" */
export function fmtDay(iso: string): string {
  const [, m, d] = iso.split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1]}`
}
/** "5 April 2026" */
export function fmtDayLong(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${Number(d)} ${MONTHS_LONG[Number(m) - 1]} ${y}`
}
export function fmtMonth(iso: string): string {
  return MONTHS[Number(iso.split('-')[1]) - 1]!
}
/** Monday → "30 Mar – 5 Apr" */
export function fmtWeekRange(monday: string): string {
  const t = new Date(`${monday}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + 6)
  return `${fmtDay(monday)} – ${fmtDay(t.toISOString().slice(0, 10))}`
}
/** 21254 → "5:54:14", 3600 → "1:00:00" */
export function fmtClock(sec: number): string {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}
/** 6853 → "1h 54m" */
export function fmtHm(sec: number): string {
  const m = Math.round(sec / 60)
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`
}

export const SPORT_NAME: Record<WrappedSport, string> = { swim: 'Swim', bike: 'Bike', run: 'Run', strength: 'Strength', other: 'Other' }
/** Sports shown in a stable order. */
export const SPORT_ORDER: WrappedSport[] = ['bike', 'run', 'swim', 'strength', 'other']

export const BUCKET_LABEL = {
  early: 'an early bird',
  morning: 'a morning person',
  lunch: 'a lunchtime trainer',
  afternoon: 'an afternoon trainer',
  evening: 'an evening person',
  night: 'a night owl',
} as const
export const BUCKET_HOURS = {
  early: '4 to 7 am',
  morning: '7 to 11 am',
  lunch: '11 am to 2 pm',
  afternoon: '2 to 5 pm',
  evening: '5 to 10 pm',
  night: 'after 10 pm',
} as const

export function raceDistanceLabel(d: string): string {
  return ({ sprint: 'Sprint', olympic: 'Olympic', '70.3': '70.3', ironman: 'Ironman', custom: 'Race' } as Record<string, string>)[d] ?? d
}

/** Deterministic pseudo-random in [0,1) for decorative geometry. */
export function seeded(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** The year a Wrapped link should open: last year during January, else this year. `todayIso` is the athlete-local date. */
export function wrappedYear(todayIso: string): number {
  const [y, m] = todayIso.split('-').map(Number)
  return m === 1 ? y! - 1 : y!
}
/** Home shows the card from 1 December to 31 January. */
export function wrappedSeason(todayIso: string): boolean {
  const m = Number(todayIso.split('-')[1])
  return m === 12 || m === 1
}
