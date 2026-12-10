import { addDays, isoDate, parseISO } from '../plan/date'
import { projectFitness, type FitnessPoint } from './fitness'

/**
 * One race-day fitness projection for every surface (Fitness → Race progress,
 * the Season river and its header). Pure.
 *
 * Load model per future day:
 *   - the effective plan's load, when the plan covers the day AND its
 *     Monday-week has any planned load (rest days in a planned week count as 0);
 *   - else the outline's weekly target spread evenly over the week, when the
 *     plan has one for that Monday-week (rolling plans: weeks not drafted yet);
 *   - otherwise "current rhythm": the athlete's average daily load over the
 *     last RHYTHM_DAYS, tapered into the race (A 14 d, B 10 d, C 7 d, down to
 *     45 %) and held at 45 % after it.
 *
 * Rolling plans only draft the next week, so their future weeks are empty:
 * without the outline / rhythm fallbacks the projection decays to 0 (the old
 * Season "Race CTL 0"). `basis` says which model produced the number; outline
 * days count as plan days.
 */

export const RHYTHM_DAYS = 28
export const TAPER_FLOOR = 0.45

export type ProjectionBasis = 'plan' | 'rhythm' | 'mixed'

export type ProjectionResult = {
  points: FitnessPoint[]
  basis: ProjectionBasis
  /** Future days driven by the plan / by current rhythm. */
  planDays: number
  /** Of `planDays`, those driven by the outline's weekly target. */
  outlineDays: number
  rhythmDays: number
  /** Average daily load used for rhythm days (before taper). */
  rhythmDailyLoad: number
  /** Last day the plan drove the projection, null when it never did. */
  planUntil: string | null
}

export type ProjectionInput = {
  /** Last real point (usually today). The projection starts the day after. */
  seed: { date: string; ctl: number; atl: number }
  endDate: string
  /** Actual load per day (history up to the seed date). */
  dailyLoad: Map<string, number>
  /** Planned load per day from the effective plan (already in load units). */
  plannedLoadByDay?: Map<string, number> | null
  planWindow?: { startDate: string; endDate: string } | null
  /** Outline load per Monday-week (see `outlineWeekLoads`), used for weeks of
   *  the plan window that have no planned sessions. */
  outlineLoadByWeek?: Map<string, number> | null
  race?: { date: string; priority: 'A' | 'B' | 'C' | string | null } | null
  rhythmDays?: number
}

const isoAdd = (d: string, n: number) => isoDate(addDays(parseISO(d), n))
const dayMs = 86_400_000
export function mondayOf(d: string): string {
  const dow = (parseISO(d).getUTCDay() + 6) % 7
  return isoAdd(d, -dow)
}

export function taperDaysFor(priority: string | null | undefined): number {
  return priority === 'A' ? 14 : priority === 'B' ? 10 : 7
}

/** Average daily load over the `days` days ending on `endDate` (inclusive). */
export function rhythmDailyLoad(dailyLoad: Map<string, number>, endDate: string, days = RHYTHM_DAYS): number {
  const from = isoAdd(endDate, -(days - 1))
  let sum = 0
  for (const [d, v] of dailyLoad) if (d >= from && d <= endDate) sum += v
  return sum / Math.max(1, days)
}

export function projectRaceFitness(input: ProjectionInput): ProjectionResult {
  const { seed, endDate } = input
  const avg = rhythmDailyLoad(input.dailyLoad, seed.date, input.rhythmDays ?? RHYTHM_DAYS)
  const planned = input.plannedLoadByDay ?? new Map<string, number>()
  const win = input.planWindow ?? null

  // Planned load per Monday-week inside the plan window.
  const weekLoad = new Map<string, number>()
  if (win) {
    for (const [d, v] of planned) {
      if (d < win.startDate || d > win.endDate || !(v > 0)) continue
      const wk = mondayOf(d)
      weekLoad.set(wk, (weekLoad.get(wk) ?? 0) + v)
    }
  }
  const usesPlan = (d: string) => !!win && d >= win.startDate && d <= win.endDate && (weekLoad.get(mondayOf(d)) ?? 0) > 0

  const race = input.race ?? null
  const taperDays = taperDaysFor(race?.priority ?? null)
  const raceMs = race ? parseISO(race.date).getTime() : null
  const taperStartMs = raceMs !== null ? raceMs - taperDays * dayMs : null
  const rhythmFor = (d: string) => {
    if (raceMs === null || taperStartMs === null) return avg
    const t = parseISO(d).getTime()
    if (t <= taperStartMs) return avg
    if (t > raceMs) return avg * TAPER_FLOOR
    const frac = Math.min(1, (t - taperStartMs) / Math.max(1, raceMs - taperStartMs))
    return avg * (1 - (1 - TAPER_FLOOR) * frac)
  }

  const outline = input.outlineLoadByWeek ?? null
  const outlineFor = (d: string) =>
    outline && win && d >= win.startDate && d <= win.endDate ? (outline.get(mondayOf(d)) ?? 0) : 0

  let planDays = 0
  let outlineDays = 0
  let rhythmDays = 0
  let planUntil: string | null = null
  const loadForDate = (d: string) => {
    if (usesPlan(d)) {
      planDays++
      planUntil = d
      return planned.get(d) ?? 0
    }
    const week = outlineFor(d)
    if (week > 0) {
      planDays++
      outlineDays++
      planUntil = d
      return week / 7
    }
    rhythmDays++
    return rhythmFor(d)
  }
  const points = endDate > seed.date ? projectFitness({ seed, endDate, loadForDate }) : []
  const basis: ProjectionBasis = rhythmDays === 0 ? 'plan' : planDays === 0 ? 'rhythm' : 'mixed'
  return { points, basis, planDays, outlineDays, rhythmDays, rhythmDailyLoad: Math.round(avg * 10) / 10, planUntil }
}

/** Planned load per day from effective sessions × the athlete's load per minute. */
export function plannedLoadByDay(
  sessions: Array<{ scheduledDate: string; type: string; durationMin: number | null }>,
  loadPerMin: number,
): Map<string, number> {
  const out = new Map<string, number>()
  for (const s of sessions) {
    if (s.type === 'rest' || !s.durationMin) continue
    out.set(s.scheduledDate, (out.get(s.scheduledDate) ?? 0) + s.durationMin * loadPerMin)
  }
  return out
}

/**
 * Outline load per Monday-week: the week's target time (`plan_weeks.target_load`
 * stores MINUTES) × the athlete's recent load per minute. Weeks without a
 * target are left out.
 */
export function outlineWeekLoads(
  planStartDate: string,
  weeks: Array<{ weekNumber: number; targetLoad: number | null }>,
  loadPerMin: number,
): Map<string, number> {
  const out = new Map<string, number>()
  const firstMonday = mondayOf(planStartDate)
  for (const w of weeks) {
    if (!w.targetLoad || w.targetLoad <= 0) continue
    out.set(isoAdd(firstMonday, (w.weekNumber - 1) * 7), w.targetLoad * loadPerMin)
  }
  return out
}

/** Short athlete-facing label for the basis. */
export function projectionBasisLabel(r: Pick<ProjectionResult, 'basis' | 'planUntil'>): string {
  if (r.basis === 'plan') return 'From your plan'
  if (r.basis === 'rhythm') return 'If you keep your current rhythm'
  return 'Plan, then your current rhythm'
}
