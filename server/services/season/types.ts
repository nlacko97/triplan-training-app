/**
 * Wire types for GET /api/season — the "Season river" timeline. Pure types
 * (no runtime imports) so the client can `import type` them directly.
 */

/** Sports the actual-load bars stack by, in fixed bottom→top order. Anything
 *  else (ski, climbing, …) folds into `other` so the palette never grows. */
export const SEASON_SPORTS = ['swim', 'bike', 'run', 'strength', 'other'] as const
export type SeasonSport = (typeof SEASON_SPORTS)[number]
export type SportNumbers = Record<SeasonSport, number>

export type SeasonPhase = 'base' | 'build' | 'peak' | 'taper' | 'race' | 'recovery'
export type HrvStatus = 'low' | 'normal' | 'high'

export type SeasonRace = {
  id: number
  name: string
  date: string
  distance: string
  /** From the active plan's plan_races; null when the race isn't in the plan. */
  priority: 'A' | 'B' | 'C' | null
  isTarget: boolean
  /** The race the user picked on the page (`?race=`), if any. */
  isSelected: boolean
}

/** Consecutive same-phase plan weeks collapsed into one band. */
export type SeasonPhaseBand = {
  phase: SeasonPhase
  /** First day (Monday of the first week). */
  start: string
  /** Last day inclusive. */
  end: string
  fromWeek: number
  toWeek: number
}

export type SeasonDay = {
  date: string
  /** Planned minutes (rest sessions excluded). */
  plannedMin: number
  /** Planned minutes converted to load with the athlete's recent load/minute. */
  plannedLoad: number
  /** Actual training load, total and per sport. */
  load: number
  loadBySport: SportNumbers
  /** Actual minutes, total and per sport. */
  actualMin: number
  minBySport: SportNumbers
  ctl: number | null
  atl: number | null
  tsb: number | null
  /** True for days after today (CTL/ATL are a model projection). */
  projected: boolean
  hrv: number | null
  hrvStatus: HrvStatus | null
}

export type SeasonWeek = {
  /** Monday of the ISO week. */
  weekStart: string
  /** Plan week number when the week falls inside the active plan. */
  weekNumber: number | null
  phase: SeasonPhase | null
  plannedMin: number
  plannedLoad: number
  /** plan_weeks.target_load (minutes). */
  targetMin: number | null
  load: number
  loadBySport: SportNumbers
  actualMin: number
  minBySport: SportNumbers
  /** CTL/ATL/TSB at the last day of the week inside the window. */
  ctl: number | null
  atl: number | null
  tsb: number | null
  projected: boolean
  /** Count of wellness days in each HRV state. */
  hrvLow: number
  hrvNormal: number
  hrvHigh: number
}

export type SeasonPlannedSession = {
  key: string
  date: string
  weekNumber: number
  type: string
  title: string
  durationMin: number | null
  /** Matched synced workout (reconciliation) when there is one. */
  externalId: string | null
  status: 'completed' | 'skipped' | null
}

export type SeasonActivity = {
  externalId: string
  date: string
  sport: string
  title: string
  durationMin: number | null
  distanceKm: number | null
  load: number | null
}

export type SeasonMarker = {
  date: string
  kind: 'test' | 'key'
  label: string
  /** planned = from the plan, actual = detected from a synced activity title. */
  source: 'planned' | 'actual'
}

export type SeasonResponse = {
  today: string
  start: string
  end: string
  plan: { id: number; name: string; startDate: string; endDate: string } | null
  /** Season target the projection runs to (earliest upcoming A race). */
  targetRace: SeasonRace | null
  /** Race picked on the page; may be a past race. */
  selectedRace: SeasonRace | null
  /** Races inside the window (flags on the river). */
  races: SeasonRace[]
  /** Every race the athlete has, for the picker (can reach outside the window). */
  allRaces: SeasonRace[]
  phases: SeasonPhaseBand[]
  days: SeasonDay[]
  weeks: SeasonWeek[]
  planned: SeasonPlannedSession[]
  activities: SeasonActivity[]
  markers: SeasonMarker[]
  fitness: {
    ctlNow: number | null
    atlNow: number | null
    tsbNow: number | null
    /** Projected CTL on the target race day (or window end). */
    projectedEndCtl: number | null
    /** Which load model drove the projection (server/services/insights/projection.ts). */
    projectionBasis: 'plan' | 'rhythm' | 'mixed' | null
    projectionLabel: string | null
    projectionPlanUntil: string | null
    /** CTL / TSB on the selected race's day (actual when it is in the past). */
    selectedRaceCtl: number | null
    selectedRaceTsb: number | null
    /** Load per planned minute used for plannedLoad + projection. */
    loadPerMin: number
  }
}
