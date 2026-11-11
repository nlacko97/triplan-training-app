import type { LongestBreak, SportPerWeek, Streaks, TypicalDay } from '../consistency'

/** One calendar day on the consistency heatmap. `load` is that day's total training load. */
export type ConsistencyDay = { date: string; load: number; count: number }

export type ConsistencyResponse = {
  from: string
  to: string
  /** Athlete-local today. */
  today: string
  days: ConsistencyDay[]
  /** Streaks over the past year, so "longest" is not capped by the chart window. */
  streak: Streaks
  /** Average load per weekday over the window, split by sport. */
  typicalWeek: TypicalDay[]
  /** Sessions per week by sport vs the plan, over `perWeekSpan`. */
  perWeek: SportPerWeek[]
  perWeekSpan: { from: string; to: string; weeks: number; hasPlan: boolean }
  activeDays: number
  /** Longest untrained stretch in the window, with the notebook illness/injury/travel note that overlaps it. */
  longestBreak: (LongestBreak & { reason: string | null }) | null
  /** Plan sessions done, in the window and in the last 4 weeks. Null without an active plan. */
  plan: {
    window: { done: number; planned: number; pct: number | null }
    last4w: { done: number; planned: number; pct: number | null }
  } | null
}
