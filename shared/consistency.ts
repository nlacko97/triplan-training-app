/**
 * Consistency maths for the Fitness page's Consistency card. Pure, UTC day
 * arithmetic on YYYY-MM-DD strings only: never `new Date()` local time, because
 * a daylight-saving change makes one calendar day 23 or 25 hours long, and
 * "next day = +86 400 000 ms" then silently breaks a streak (the old card showed
 * a 28-day current streak next to a 21-day "longest" for exactly that reason).
 */

const DAY_MS = 86_400_000
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
export const addIso = (iso: string, n: number): string => new Date(ms(iso) + n * DAY_MS).toISOString().slice(0, 10)
export const diffDays = (a: string, b: string): number => Math.round((ms(b) - ms(a)) / DAY_MS)
/** Monday = 0 … Sunday = 6. */
export const weekdayIndex = (iso: string): number => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7
export const mondayOfIso = (iso: string): string => addIso(iso, -weekdayIndex(iso))

export type Streaks = { current: number; longest: number }

/**
 * Current streak: consecutive trained days ending today. Today may still be
 * empty (the day is not over), so counting starts from yesterday then.
 * Longest: the longest run in `days`; never below the current streak.
 */
export function streaks(days: Iterable<string>, today: string): Streaks {
  const set = new Set(days)
  let current = 0
  let cursor = set.has(today) ? today : addIso(today, -1)
  while (set.has(cursor)) {
    current++
    cursor = addIso(cursor, -1)
  }
  let longest = 0
  let run = 0
  let prev: string | null = null
  for (const d of [...set].sort()) {
    run = prev && diffDays(prev, d) === 1 ? run + 1 : 1
    if (run > longest) longest = run
    prev = d
  }
  return { current, longest: Math.max(longest, current) }
}

export type SportKey = 'swim' | 'bike' | 'run' | 'strength' | 'other'
/** Fold any activity sport into the five buckets the card draws. */
export const sportBucket = (sport: string): SportKey => (sport === 'swim' || sport === 'bike' || sport === 'run' || sport === 'strength' ? sport : 'other')
const BUCKETS: SportKey[] = ['swim', 'bike', 'run', 'strength', 'other']

export type ActivityLite = { date: string; sport: string; load: number; minutes: number }

export type TypicalDay = {
  /** Monday = 0 … Sunday = 6. */
  weekday: number
  /** How many of this weekday fall in the window. */
  occurrences: number
  /** Average training load per occurrence (rest days count as 0). */
  avgLoad: number
  /** Average moving minutes per occurrence. */
  avgMin: number
  /** Average load per occurrence, by sport bucket (only sports that appeared). */
  bySport: Array<{ sport: SportKey; avgLoad: number }>
}

/**
 * The shape of an average week: for each weekday, the mean load over every
 * such day in [from, to], rest days included, split by sport. A rest day
 * pulls the mean down, so it is the day's habit that shows, not just its best.
 */
export function typicalWeek(acts: ActivityLite[], from: string, to: string): TypicalDay[] {
  const occ = Array.from({ length: 7 }, () => 0)
  for (let d = from; d <= to; d = addIso(d, 1)) occ[weekdayIndex(d)]!++
  const load = Array.from({ length: 7 }, () => 0)
  const min = Array.from({ length: 7 }, () => 0)
  const by = Array.from({ length: 7 }, () => new Map<SportKey, number>())
  for (const a of acts) {
    if (a.date < from || a.date > to) continue
    const w = weekdayIndex(a.date)
    const k = sportBucket(a.sport)
    load[w]! += a.load
    min[w]! += a.minutes
    by[w]!.set(k, (by[w]!.get(k) ?? 0) + a.load)
  }
  return occ.map((n, weekday) => ({
    weekday,
    occurrences: n,
    avgLoad: n ? Math.round(load[weekday]! / n) : 0,
    avgMin: n ? Math.round(min[weekday]! / n) : 0,
    bySport: BUCKETS.filter((k) => (by[weekday]!.get(k) ?? 0) > 0).map((k) => ({ sport: k, avgLoad: Math.round((by[weekday]!.get(k) ?? 0) / n) })),
  }))
}

const DAY_NAME = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/** "Saturday is your big day (avg 160); Monday your lightest (avg 35)." Null when the week is flat or empty. */
export function typicalWeekTakeaway(days: TypicalDay[]): string | null {
  const live = days.filter((d) => d.occurrences > 0)
  if (live.length < 2) return null
  const big = live.reduce((a, b) => (b.avgLoad > a.avgLoad ? b : a))
  const light = live.reduce((a, b) => (b.avgLoad < a.avgLoad ? b : a))
  if (big.avgLoad <= 0 || big.weekday === light.weekday) return null
  // a flat week (biggest day under 1.25× the lightest) has no "big day"
  if (big.avgLoad < light.avgLoad * 1.25) return 'Your load is spread evenly across the week.'
  return `${DAY_NAME[big.weekday]} is your big day (avg ${big.avgLoad}); ${DAY_NAME[light.weekday]} your lightest (avg ${light.avgLoad}).`
}

export type SportPerWeek = { sport: 'swim' | 'bike' | 'run'; actual: number; planned: number | null }

/**
 * Average sessions per week for swim, bike and run over [from, to], against
 * the plan's average for the same days. `planned` is null without a plan.
 * Both sides use the same span, so weeks the plan did not cover are not
 * counted as "missed".
 */
export function sessionsPerWeek(
  acts: Array<{ date: string; sport: string }>,
  plannedSessions: Array<{ date: string; type: string }> | null,
  from: string,
  to: string,
): SportPerWeek[] {
  const weeks = Math.max(1, (diffDays(from, to) + 1) / 7)
  return (['swim', 'bike', 'run'] as const).map((sport) => {
    const actual = acts.filter((a) => a.sport === sport && a.date >= from && a.date <= to).length / weeks
    const planned = plannedSessions ? plannedSessions.filter((p) => p.type === sport && p.date >= from && p.date <= to).length / weeks : null
    return { sport, actual: Math.round(actual * 10) / 10, planned: planned === null ? null : Math.round(planned * 10) / 10 }
  })
}

export type LongestBreak = { days: number; start: string; end: string; ongoing: boolean }

/**
 * Longest run of untrained days between the first trained day in the window
 * and today. A break still running today is reported with `ongoing: true`.
 * Null when there was never a gap (or no training at all).
 */
export function longestBreak(days: Iterable<string>, from: string, to: string): LongestBreak | null {
  const trained = [...new Set(days)].filter((d) => d >= from && d <= to).sort()
  if (trained.length === 0) return null
  let best: LongestBreak | null = null
  const consider = (start: string, end: string, ongoing: boolean) => {
    const n = diffDays(start, end) + 1
    if (n > 0 && (!best || n > best.days)) best = { days: n, start, end, ongoing }
  }
  for (let i = 1; i < trained.length; i++) consider(addIso(trained[i - 1]!, 1), addIso(trained[i]!, -1), false)
  consider(addIso(trained[trained.length - 1]!, 1), to, true)
  return best
}

export type PlannedLite = { sessionId: string; weekNumber: number; sessionDate: string; type: string }

/**
 * Share of planned sessions done. A session is done when the reconciliation
 * engine matched it (or the athlete locked/logged it), or, with no match row at
 * all (older than the engine's window), a session of the same sport happened that day.
 */
export function planDone(
  planned: PlannedLite[],
  doneKeys: Set<string>,
  knownKeys: Set<string>,
  sportsByDay: Map<string, Set<string>>,
  today: string,
  from: string,
): { done: number; planned: number; pct: number | null } {
  let done = 0
  let total = 0
  for (const s of planned) {
    if (s.sessionDate < from || s.sessionDate > today) continue
    const key = `${s.sessionId}_${s.weekNumber}`
    total++
    if (doneKeys.has(key)) done++
    else if (!knownKeys.has(key) && sportsByDay.get(s.sessionDate)?.has(s.type)) done++
  }
  return { done, planned: total, pct: total > 0 ? Math.round((done / total) * 100) : null }
}
