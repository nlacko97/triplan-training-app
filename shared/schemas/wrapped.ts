/**
 * Season Wrapped (docs/plans/season-wrapped.md): shapes shared by the server
 * (compute, API) and the story pages.
 *
 * `WrappedData` is deterministic facts. Every section is optional: leave it out
 * when there isn't enough data. It never holds health data (HRV, sleep, resting
 * HR, weight, cycle) or notebook content.
 */

/** Bump when the shape of WrappedData changes; stale rows are recomputed. */
export const WRAPPED_DATA_VERSION = '2'

export type WrappedSport = 'swim' | 'bike' | 'run' | 'strength' | 'other'
export const WRAPPED_SPORTS: readonly WrappedSport[] = ['swim', 'bike', 'run', 'strength', 'other']

export type WrappedSportTotals = { hours: number; km: number; sessions: number }

export type WrappedTotals = {
  hours: number
  km: number
  sessions: number
  activeDays: number
  /** Device elevation gain, metres. */
  elevationM: number
  bySport: Partial<Record<WrappedSport, WrappedSportTotals>>
}

export type WrappedBiggestWeek = {
  /** Monday, YYYY-MM-DD. */
  weekStart: string
  hours: number
  load: number
  sessions: number
  /** Hours per sport that week. */
  bySport: Partial<Record<WrappedSport, number>>
}

export type WrappedLongest = {
  distanceKm: number
  timeSec: number
  date: string
  title: string
  /** intervals.icu external id (activity link). Null for Garmin-projected rows is still the `g…` id. */
  externalId: string
}

export type WrappedFitness = {
  /** One CTL point per week (the Sunday), January to December. */
  weekly: Array<{ date: string; ctl: number }>
  startCtl: number
  endCtl: number
  peakCtl: number
  peakDate: string
}

export type WrappedPr = {
  id: string
  label: string
  /** Human formatted value, e.g. "1:42:10", "310 W", "5:30 /km". */
  valueText: string
  date: string
  sport: 'swim' | 'bike' | 'run' | 'volume'
  externalId: string | null
}

export type WrappedRace = {
  name: string
  date: string
  distance: string
  location: string | null
  /** Finish time of the race-day activity, when one matched. */
  timeSec: number | null
  externalId: string | null
}

export type WrappedConsistency = {
  /** Weeks with at least 3 sessions. */
  strongWeeks: number
  /** Weeks of the year that had started by the end of the period. */
  totalWeeks: number
  longestStreakWeeks: number
  /** One flag per week from the first Monday on: had at least 3 sessions. */
  weeks: boolean[]
}

export type HourBucket = 'early' | 'morning' | 'lunch' | 'afternoon' | 'evening' | 'night'
export type WrappedRhythm = {
  hourBucket: HourBucket
  /** 0 = Monday. */
  weekday: number
  /** Sessions per weekday, Monday first. */
  byWeekday: number[]
}

export type WrappedFun = { id: string; text: string; value: number; unit: string }

export type WrappedFeel = { date: string; title: string; sport: string; externalId: string }

export type WrappedData = {
  year: number
  /** Number of activities counted. */
  activityCount: number
  /** True when the year has fewer than 10 activities: show the "just starting" story. */
  early: boolean
  totals?: WrappedTotals
  biggestWeek?: WrappedBiggestWeek
  longest?: { ride?: WrappedLongest; run?: WrappedLongest; swim?: WrappedLongest }
  fitness?: WrappedFitness
  prs?: WrappedPr[]
  races?: WrappedRace[]
  consistency?: WrappedConsistency
  rhythm?: WrappedRhythm
  fun?: WrappedFun[]
  feel?: WrappedFeel
}

/** Sections the athlete can switch on or off for the public page. */
export const SHARE_SECTIONS = [
  'totals',
  'biggestWeek',
  'longest',
  'fitness',
  'prs',
  'races',
  'consistency',
  'rhythm',
  'fun',
  'story',
  'feel',
] as const
export type ShareSection = (typeof SHARE_SECTIONS)[number]
export type ShareOptions = Record<ShareSection, boolean>

export const SHARE_SECTION_LABELS: Record<ShareSection, string> = {
  totals: 'Totals and sport split',
  biggestWeek: 'Biggest week',
  longest: 'Longest days',
  fitness: 'Fitness mountain range',
  prs: 'Personal records',
  races: 'Races',
  consistency: 'Consistency',
  rhythm: 'When you train',
  fun: 'Fun comparisons',
  story: 'Coach story',
  feel: 'Best-feeling session',
}

/** Everything on except `feel`. */
export function defaultShareOptions(): ShareOptions {
  return Object.fromEntries(SHARE_SECTIONS.map((s) => [s, s !== 'feel'])) as ShareOptions
}

export function normalizeShareOptions(raw: unknown): ShareOptions {
  const out = defaultShareOptions()
  if (raw && typeof raw === 'object') {
    for (const s of SHARE_SECTIONS) {
      const v = (raw as Record<string, unknown>)[s]
      if (typeof v === 'boolean') out[s] = v
    }
  }
  return out
}

/** The athlete's own recap (GET /api/wrapped/:year). */
export type ApiWrapped = {
  year: number
  firstName: string
  data: WrappedData
  story: string | null
  /** Sharing is on: the recap is frozen until the athlete presses "Update". */
  frozen: boolean
  shareToken: string | null
  shareOptions: ShareOptions
  sharedAt: string | null
  updatedAt: string
}

/** The public page (GET /api/wrapped/public/:token). First name only; never email or user id. */
export type ApiPublicWrapped = {
  year: number
  firstName: string
  data: WrappedData
  story: string | null
}
