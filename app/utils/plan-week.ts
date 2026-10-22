import { addDaysIso } from '~~/shared/planRules'

type WeekLike = { weekStartDate: string }

/**
 * The plan week containing `todayIso`, or null when today falls before the
 * first week or after the last one. The last week ends 7 days after it
 * starts; without that bound a finished plan reads as "this week" forever.
 */
export function findCurrentPlanWeek<W extends WeekLike>(weeks: W[], todayIso: string): W | null {
  return (
    weeks.find((w, i) => {
      const end = weeks[i + 1]?.weekStartDate ?? addDaysIso(w.weekStartDate, 7)
      return todayIso >= w.weekStartDate && todayIso < end
    }) ?? null
  )
}

/** True once today is past the plan's final week. */
export function isPlanFinished(weeks: WeekLike[], todayIso: string): boolean {
  const last = weeks[weeks.length - 1]
  return !!last && todayIso >= addDaysIso(last.weekStartDate, 7)
}
