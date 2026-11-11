import { addDays, isoDate, parseISO } from '../plan/date'
import { projectFitness, type FitnessPoint } from './fitness'

/**
 * One race-day fitness projection for every surface (Fitness → Race progress,
 * the Season river and its header). Pure.
 *
 * Load model per future day:
 *   - the effective plan's load, when the plan covers the day AND its
 *     Monday-week has any planned load (rest days in a planned week count as 0);
 *   - otherwise "current rhythm": the athlete's average daily load over the
 *     last RHYTHM_DAYS, tapered into the race (A 14 d, B 10 d, C 7 d, down to
 *     45 %) and held at 45 % after it.
 *
 * Rolling plans only draft the next week, so their future weeks are empty:
 * without the rhythm fallback the projection decays to 0 (the old Season
 * "Race CTL 0"). `basis` says which model produced the number.
 */

export const RHYTHM_DAYS = 28
export const TAPER_FLOOR = 0.45

export type ProjectionBasis = 'plan' | 'rhythm' | 'mixed'

export type ProjectionResult = {
  points: FitnessPoint[]
  basis: ProjectionBasis
  /** Future days driven by the plan / by current rhythm. */
  planDays: number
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
  race?: { date: string; priority: 'A' | 'B' | 'C' | string | null } | null
  rhythmDays?: number
}

const isoAdd = (d: string, n: number) => isoDate(addDays(parseISO(d), n))
const dayMs = 86_400_000
function mondayOf(d: string): string {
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

  let planDays = 0
  let rhythmDays = 0
  let planUntil: string | null = null
  const loadForDate = (d: string) => {
    if (usesPlan(d)) {
      planDays++
      planUntil = d
      return planned.get(d) ?? 0
    }
    rhythmDays++
    return rhythmFor(d)
  }
  const points = endDate > seed.date ? projectFitness({ seed, endDate, loadForDate }) : []
  const basis: ProjectionBasis = rhythmDays === 0 ? 'plan' : planDays === 0 ? 'rhythm' : 'mixed'
  return { points, basis, planDays, rhythmDays, rhythmDailyLoad: Math.round(avg * 10) / 10, planUntil }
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

/** Short athlete-facing label for the basis. */
export function projectionBasisLabel(r: Pick<ProjectionResult, 'basis' | 'planUntil'>): string {
  if (r.basis === 'plan') return 'From your plan'
  if (r.basis === 'rhythm') return 'If you keep your current rhythm'
  return 'Plan, then your current rhythm'
}
