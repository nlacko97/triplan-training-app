/**
 * Pure, data-only training-plan rules shared by the client (week composer
 * live preview) and the server (coach policy engine + move endpoint).
 *
 * Nothing in here touches the DB, Nuxt, or Nitro — every function takes plain
 * session objects and returns plain values, so the exact same code decides
 * whether a drag on the week board is allowed and whether the server accepts
 * the resulting PUT.
 *
 * Two families of rules live here:
 *   1. Rules extracted verbatim from the coach policy engine
 *      (server/services/coach/policy.ts): intensity classification, hard-day
 *      stacking (same day / consecutive days), sport duration caps, phase load
 *      caps, race-week growth cap, long-run / long-ride growth caps.
 *   2. Reschedule-only rules (`evaluateMove`) layered on top: long-session
 *      spacing, max hard days per week, crowded days, past dates, race weeks.
 *
 * Severity: `hard` blocks the move (client snaps back, server 422s);
 * `soft` allows it but should be confirmed / surfaced.
 */
import type { PlanSessionType, SessionTarget } from './schemas/plan'

/* ─────────────────────────── Types ─────────────────────────── */

/** Minimal session shape the rules need. Both `ApiPlanSession` (client) and
 *  `PlanSliceSession` (server) satisfy it structurally. */
export type RuleSession = {
  id: number
  type: PlanSessionType
  title: string
  description?: string | null
  durationMin: number | null
  target?: Partial<SessionTarget> | null
  scheduledDate: string // YYYY-MM-DD
}

export type PlanPhaseKey = 'base' | 'build' | 'peak' | 'taper' | 'race' | 'recovery'

export type RuleSeverity = 'hard' | 'soft'

export type RuleIssue = {
  code:
    | 'hard_same_day'
    | 'hard_consecutive'
    | 'max_hard_days'
    | 'long_spacing'
    | 'crowded_day'
    | 'past_date'
    | 'race_week'
    | 'race_week_growth'
    | 'phase_load_cap'
    | 'out_of_plan'
  severity: RuleSeverity
  message: string
  /** The date the issue is anchored to (for inline column rendering). */
  date?: string
}

export type Intensity = 'rest' | 'easy' | 'moderate' | 'hard'

/* ─────────────────────────── Constants (from policy.ts) ─────────────────────────── */

export const HIGH_INTENSITY_REGEX =
  /\b(interval|threshold|tempo|vo2|max effort|anaerobic|race pace|hill repeats?|hard)\b/i
export const LONG_RUN_REGEX = /\blong run|endurance run|steady run\b/i
export const LONG_BIKE_REGEX = /\blong ride|endurance ride|steady ride\b/i
const MODERATE_REGEX = /\b(sweet ?spot|steady|aerobic threshold|fartlek|progression|strides|z3)\b/i

export const SPORT_DURATION_CAP_MIN: Record<PlanSessionType, number> = {
  run: 180,
  bike: 360,
  swim: 180,
  brick: 360,
  strength: 180,
  rest: 30,
  test: 240,
}

export const WEEK_LOAD_INCREASE_CAP: Record<PlanPhaseKey, number> = {
  base: 0.18,
  build: 0.12,
  peak: 0.12,
  taper: 0.08,
  recovery: 0.08,
  race: 0.0,
}

export const RACE_WEEK_MAX_DELTA_MIN = 10
export const RACE_WEEK_FORBIDS_ADD = true
export const LONG_RUN_CAP_MULT = 1.2
export const LONG_BIKE_CAP_MULT = 1.25
export const WEEKLY_DELTA_REVIEW_THRESHOLD_MIN = 25
/** Absolute slack (minutes) on top of the phase % cap — policy's "+10". */
export const PHASE_CAP_SLACK_MIN = 10

/* Reschedule-only thresholds */
export const MAX_HARD_DAYS_PER_WEEK = 3
export const MAX_SESSIONS_PER_DAY = 3
/** A run/bike at or above these durations counts as a "long" session even
 *  when its title isn't tagged. */
export const LONG_RUN_MIN = 75
export const LONG_BIKE_MIN = 150

/* ─────────────────────────── Date helpers ─────────────────────────── */

const DAY_MS = 86_400_000

export function isoToUtcMs(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`)
}

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(isoToUtcMs(iso))
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((isoToUtcMs(b) - isoToUtcMs(a)) / DAY_MS)
}

/** ISO day of week, 1 = Mon … 7 = Sun. */
export function isoDayOfWeek(iso: string): number {
  const js = new Date(isoToUtcMs(iso)).getUTCDay()
  return js === 0 ? 7 : js
}

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export function weekdayShort(iso: string): string {
  return WEEKDAY_SHORT[isoDayOfWeek(iso) - 1] ?? iso
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/* ─────────────────────────── Classification ─────────────────────────── */

function textBlob(s: RuleSession): string {
  return [
    s.title,
    s.description ?? '',
    s.target?.zone ?? '',
    s.target?.intervals ?? '',
    s.target?.pacePerKm ?? '',
    s.target?.power ?? '',
  ].join(' ')
}

/** Policy-engine definition of a high-intensity ("hard") session. */
export function isHighIntensity(s: RuleSession): boolean {
  if (s.type === 'rest' || s.type === 'test') return false
  return HIGH_INTENSITY_REGEX.test(textBlob(s))
}

/** Finer-grained classification used for load weighting. `hard` is exactly
 *  `isHighIntensity`, so the two never disagree. */
export function classifyIntensity(s: RuleSession): Intensity {
  if (s.type === 'rest') return 'rest'
  if (isHighIntensity(s)) return 'hard'
  if (s.type === 'test') return 'hard'
  if (s.type === 'brick' || MODERATE_REGEX.test(textBlob(s))) return 'moderate'
  return 'easy'
}

export function isLongSession(s: RuleSession): 'run' | 'bike' | null {
  const blob = `${s.title} ${s.description ?? ''}`
  const d = s.durationMin ?? 0
  if (s.type === 'run' && ((LONG_RUN_REGEX.test(blob) && d >= 60) || d >= LONG_RUN_MIN)) return 'run'
  if (s.type === 'bike' && ((LONG_BIKE_REGEX.test(blob) && d >= 90) || d >= LONG_BIKE_MIN)) return 'bike'
  if (s.type === 'brick' && d >= LONG_BIKE_MIN) return 'bike'
  return null
}

/* ─────────────────────────── Load ─────────────────────────── */

/** TSS-per-hour by intensity (≈ IF² × 100): easy IF .65, moderate .80,
 *  hard .90; strength is a flat 40/h. A deliberately simple estimate — the
 *  plan doesn't carry per-session TSS. */
export const LOAD_PER_HOUR: Record<Intensity, number> = {
  rest: 0,
  easy: 42,
  moderate: 64,
  hard: 81,
}

export function sessionLoad(s: RuleSession): number {
  const min = s.durationMin ?? 0
  if (min <= 0) return 0
  if (s.type === 'strength') return Math.round((min / 60) * 40)
  return Math.round((min / 60) * LOAD_PER_HOUR[classifyIntensity(s)])
}

export function sumDurations(sessions: Pick<RuleSession, 'durationMin'>[]): number {
  return sessions.reduce((sum, s) => sum + (s.durationMin ?? 0), 0)
}

export type DayLoad = { date: string; minutes: number; load: number; hard: number }

/** Minutes + intensity-weighted load per date for `days` consecutive dates. */
export function dailyLoads(sessions: RuleSession[], startDate: string, days = 7): DayLoad[] {
  const out: DayLoad[] = []
  for (let i = 0; i < days; i += 1) {
    const date = addDaysIso(startDate, i)
    const onDay = sessions.filter((s) => s.scheduledDate === date && s.type !== 'rest')
    out.push({
      date,
      minutes: sumDurations(onDay),
      load: onDay.reduce((sum, s) => sum + sessionLoad(s), 0),
      hard: onDay.filter(isHighIntensity).length,
    })
  }
  return out
}

export type FitnessPoint = { date: string; ctl: number; atl: number; tsb: number }

/** Banister-style EWMA projection. TSB is reported as *morning* form
 *  (yesterday's CTL − ATL), matching intervals.icu. */
export function projectFitness(
  loads: { date: string; load: number }[],
  seed: { ctl: number; atl: number } = { ctl: 0, atl: 0 },
  ctlDays = 42,
  atlDays = 7,
): FitnessPoint[] {
  let ctl = seed.ctl
  let atl = seed.atl
  return loads.map(({ date, load }) => {
    const tsb = ctl - atl
    ctl += (load - ctl) / ctlDays
    atl += (load - atl) / atlDays
    return { date, ctl: round1(ctl), atl: round1(atl), tsb: round1(tsb) }
  })
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

/* ─────────────────────────── Policy rules (extracted) ─────────────────────────── */

export function countByDate(dates: string[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const d of dates) out.set(d, (out.get(d) ?? 0) + 1)
  return out
}

export type StackingIssue = {
  kind: 'same_day' | 'consecutive'
  dates: string[]
  count?: number
  message: string
}

/** Hard-session stacking newly introduced between two snapshots of hard-session
 *  dates (same-day stacking where the count grew; consecutive hard days where
 *  at least one of the two days wasn't hard before). */
export function detectStacking(beforeDates: string[], afterDates: string[]): StackingIssue[] {
  const issues: StackingIssue[] = []
  const beforeCounts = countByDate(beforeDates)
  const afterCounts = countByDate(afterDates)

  for (const [date, count] of afterCounts.entries()) {
    if (count > 1 && (beforeCounts.get(date) ?? 0) < count) {
      issues.push({
        kind: 'same_day',
        dates: [date],
        count,
        message: `High-intensity sessions stacked on ${date} (${count} hard sessions).`,
      })
    }
  }

  const datesAfter = [...afterCounts.keys()].sort()
  const datesBefore = new Set(beforeCounts.keys())
  for (let i = 1; i < datesAfter.length; i += 1) {
    const prev = datesAfter[i - 1]!
    const cur = datesAfter[i]!
    const gap = daysBetween(prev, cur)
    if (gap <= 1) {
      if (!datesBefore.has(prev) || !datesBefore.has(cur)) {
        issues.push({
          kind: 'consecutive',
          dates: [prev, cur],
          message: `Hard sessions on consecutive days: ${prev} and ${cur}.`,
        })
      }
    }
  }
  return issues
}

/** Policy-engine message form of `detectStacking`. */
export function detectStackingFromDates(beforeDates: string[], afterDates: string[]): string[] {
  return detectStacking(beforeDates, afterDates).map((i) => i.message)
}

/** Longest session of `sport` tagged by `tagRegex`, falling back to the
 *  longest of that sport regardless of tagging. */
export function longestTagged(
  sessions: RuleSession[],
  sport: PlanSessionType,
  tagRegex: RegExp,
): number {
  let longest = 0
  for (const s of sessions) {
    if (s.type !== sport) continue
    const blob = `${s.title} ${s.description ?? ''}`
    if (!tagRegex.test(blob)) continue
    const d = s.durationMin ?? 0
    if (d > longest) longest = d
  }
  if (longest === 0) {
    for (const s of sessions) {
      if (s.type !== sport) continue
      const d = s.durationMin ?? 0
      if (d > longest) longest = d
    }
  }
  return longest
}

/** Single-session duration cap. `beforeMin` (for edits) only flags growth. */
export function durationCapViolation(
  type: PlanSessionType,
  durationMin: number,
  beforeMin?: number,
): string | null {
  const cap = SPORT_DURATION_CAP_MIN[type]
  if (durationMin <= cap) return null
  if (beforeMin !== undefined && durationMin <= beforeMin + 1) return null
  return `${capitalize(type)} session of ${durationMin}m exceeds the ${cap}m cap.`
}

export function phaseLoadAllowance(phase: PlanPhaseKey, baselineMin: number): number {
  return baselineMin * (1 + WEEK_LOAD_INCREASE_CAP[phase]) + PHASE_CAP_SLACK_MIN
}

export type WeekLoadCheck = {
  allowed: number
  raceWeekExceeded: string | null
  phaseCapExceeded: string | null
}

/** Race-week growth cap + phase load cap (vs. the week's baseline minutes). */
export function checkWeekLoad(input: {
  weekNumber: number
  phase: PlanPhaseKey
  isRaceWeek: boolean
  baselineMin: number
  beforeMin: number
  afterMin: number
}): WeekLoadCheck {
  const delta = input.afterMin - input.beforeMin
  const allowed = phaseLoadAllowance(input.phase, input.baselineMin)
  return {
    allowed,
    raceWeekExceeded:
      input.isRaceWeek && delta > RACE_WEEK_MAX_DELTA_MIN
        ? `Race week ${input.weekNumber} cannot grow by more than ${RACE_WEEK_MAX_DELTA_MIN}m (delta ${Math.round(delta)}m).`
        : null,
    phaseCapExceeded:
      input.afterMin > allowed && delta > 0.5
        ? `Week ${input.weekNumber} (${input.phase}) load cap exceeded: ${Math.round(input.afterMin)}m > ${Math.round(allowed)}m.`
        : null,
  }
}

/** Long run / long ride growth caps vs. the baseline week. */
export function checkLongSessionGrowth(
  weekNumber: number,
  baseline: RuleSession[],
  after: RuleSession[],
): string[] {
  const out: string[] = []
  const baselineLongRun = longestTagged(baseline, 'run', LONG_RUN_REGEX)
  const baselineLongBike = longestTagged(baseline, 'bike', LONG_BIKE_REGEX)
  const afterLongRun = longestTagged(after, 'run', LONG_RUN_REGEX)
  const afterLongBike = longestTagged(after, 'bike', LONG_BIKE_REGEX)
  if (baselineLongRun > 0 && afterLongRun > baselineLongRun * LONG_RUN_CAP_MULT + 10) {
    out.push(
      `Long run in week ${weekNumber} grows from ${baselineLongRun}m to ${afterLongRun}m — exceeds 20% cap.`,
    )
  }
  if (baselineLongBike > 0 && afterLongBike > baselineLongBike * LONG_BIKE_CAP_MULT + 15) {
    out.push(
      `Long bike in week ${weekNumber} grows from ${baselineLongBike}m to ${afterLongBike}m — exceeds 25% cap.`,
    )
  }
  return out
}

/* ─────────────────────────── Reschedule evaluation ─────────────────────────── */

export type MoveContext = {
  /** Every session the rules may need: the source week, the target week and
   *  (ideally) their neighbours, so boundary adjacency (Sun → Mon) is caught.
   *  Rest sessions are ignored. */
  sessions: RuleSession[]
  sessionId: number
  newDate: string
  /** Monday of the week containing `newDate` — scopes the max-hard-days rule.
   *  Defaults to the ISO Monday of `newDate`. */
  targetWeekStart?: string
  /** Plan bounds — a date outside them is a hard violation. */
  planStartDate?: string
  planEndDate?: string
  /** Target week flags. */
  isRaceWeek?: boolean
  /** Phase-cap check on cross-week moves (server only; needs baseline). */
  targetWeek?: { weekNumber: number; phase: PlanPhaseKey; baselineMin: number }
  /** Today's date (local) — moving into the past is a soft warning. */
  todayIso?: string
}

export type MoveEvaluation = {
  ok: boolean
  hard: RuleIssue[]
  soft: RuleIssue[]
  /** Sessions after the simulated move. */
  after: RuleSession[]
}

function mondayOf(iso: string): string {
  return addDaysIso(iso, -(isoDayOfWeek(iso) - 1))
}

function sportNoun(kind: 'run' | 'bike'): string {
  return kind === 'run' ? 'long run' : 'long ride'
}

/**
 * Simulate moving one session to `newDate` and report which rules it trips.
 * Stacking is evaluated "newly introduced" exactly as the policy engine does,
 * so a week that already had back-to-back hard days isn't blamed on an
 * unrelated move.
 */
export function evaluateMove(ctx: MoveContext): MoveEvaluation {
  const hard: RuleIssue[] = []
  const soft: RuleIssue[] = []
  const before = ctx.sessions.filter((s) => s.type !== 'rest')
  const moving = before.find((s) => s.id === ctx.sessionId)
  const after = before.map((s) =>
    s.id === ctx.sessionId ? { ...s, scheduledDate: ctx.newDate } : s,
  )
  if (!moving || moving.scheduledDate === ctx.newDate) {
    return { ok: true, hard, soft, after }
  }
  const newDate = ctx.newDate
  const crossWeek = mondayOf(moving.scheduledDate) !== mondayOf(newDate)

  /* Plan bounds */
  if (ctx.planStartDate && newDate < ctx.planStartDate) {
    hard.push({ code: 'out_of_plan', severity: 'hard', date: newDate, message: `${newDate} is before the plan starts (${ctx.planStartDate}).` })
  }
  if (ctx.planEndDate && newDate > ctx.planEndDate) {
    hard.push({ code: 'out_of_plan', severity: 'hard', date: newDate, message: `${newDate} is after the plan ends (${ctx.planEndDate}).` })
  }

  /* Hard-day stacking (policy rule) */
  const movingIsHard = isHighIntensity(moving)
  if (movingIsHard) {
    const beforeHi = before.filter(isHighIntensity).map((s) => s.scheduledDate)
    const afterHi = after.filter(isHighIntensity).map((s) => s.scheduledDate)
    for (const issue of detectStacking(beforeHi, afterHi)) {
      if (issue.kind === 'same_day') {
        hard.push({
          code: 'hard_same_day',
          severity: 'hard',
          date: issue.dates[0],
          message: `${issue.count} hard sessions on ${weekdayShort(issue.dates[0]!)}`,
        })
      } else {
        // Only blame this move when one side of the pair is the new date.
        if (!issue.dates.includes(newDate)) continue
        const other = issue.dates.find((d) => d !== newDate) ?? issue.dates[0]!
        hard.push({
          code: 'hard_consecutive',
          severity: 'hard',
          date: newDate,
          message: `2nd hard day in a row next to ${weekdayShort(other)}`,
        })
      }
    }

    /* Max hard days per week */
    const weekStart = ctx.targetWeekStart ?? mondayOf(newDate)
    const weekEnd = addDaysIso(weekStart, 6)
    const inWeek = (d: string) => d >= weekStart && d <= weekEnd
    const hardDaysAfter = new Set(after.filter((s) => isHighIntensity(s) && inWeek(s.scheduledDate)).map((s) => s.scheduledDate))
    const hardDaysBefore = new Set(before.filter((s) => isHighIntensity(s) && inWeek(s.scheduledDate)).map((s) => s.scheduledDate))
    if (hardDaysAfter.size > MAX_HARD_DAYS_PER_WEEK && hardDaysAfter.size > hardDaysBefore.size) {
      soft.push({
        code: 'max_hard_days',
        severity: 'soft',
        date: newDate,
        message: `${hardDaysAfter.size} hard days this week (max ${MAX_HARD_DAYS_PER_WEEK})`,
      })
    }
  }

  /* Long-session spacing: long run and long ride on the same / adjacent days */
  const movingLong = isLongSession(moving)
  if (movingLong) {
    for (const other of after) {
      if (other.id === moving.id) continue
      const otherLong = isLongSession(other)
      if (!otherLong) continue
      const gap = daysBetween(newDate, other.scheduledDate)
      if (Math.abs(gap) > 1) continue
      if (otherLong === movingLong && gap !== 0) {
        soft.push({ code: 'long_spacing', severity: 'soft', date: newDate, message: `Back-to-back ${sportNoun(movingLong)}s (${weekdayShort(other.scheduledDate)})` })
        continue
      }
      let message: string
      if (gap === 0) message = `${capitalize(sportNoun(movingLong))} on the same day as a ${sportNoun(otherLong)}`
      else if (gap === 1) message = `${capitalize(sportNoun(movingLong))} the day before ${sportNoun(otherLong)}`
      else message = `${capitalize(sportNoun(movingLong))} the day after ${sportNoun(otherLong)}`
      soft.push({ code: 'long_spacing', severity: 'soft', date: newDate, message })
    }
  }

  /* Crowded day */
  const onDay = after.filter((s) => s.scheduledDate === newDate)
  if (onDay.length > MAX_SESSIONS_PER_DAY) {
    soft.push({ code: 'crowded_day', severity: 'soft', date: newDate, message: `${onDay.length} sessions on ${weekdayShort(newDate)}` })
  }

  /* Past date */
  if (ctx.todayIso && newDate < ctx.todayIso) {
    soft.push({ code: 'past_date', severity: 'soft', date: newDate, message: 'Moving into the past' })
  }

  /* Race week (policy: race-week moves warn; growth beyond 10m is a violation) */
  if (ctx.isRaceWeek) {
    if (crossWeek && (moving.durationMin ?? 0) > RACE_WEEK_MAX_DELTA_MIN) {
      hard.push({
        code: 'race_week_growth',
        severity: 'hard',
        date: newDate,
        message: `Race week can't grow by more than ${RACE_WEEK_MAX_DELTA_MIN}m`,
      })
    } else {
      soft.push({ code: 'race_week', severity: 'soft', date: newDate, message: 'Race week — protect taper freshness' })
    }
  }

  /* Phase load cap on the target week (cross-week only) */
  if (crossWeek && ctx.targetWeek) {
    const weekStart = ctx.targetWeekStart ?? mondayOf(newDate)
    const weekEnd = addDaysIso(weekStart, 6)
    const inWeek = (s: RuleSession) => s.scheduledDate >= weekStart && s.scheduledDate <= weekEnd
    const check = checkWeekLoad({
      weekNumber: ctx.targetWeek.weekNumber,
      phase: ctx.targetWeek.phase,
      isRaceWeek: false, // race week handled above
      baselineMin: ctx.targetWeek.baselineMin,
      beforeMin: sumDurations(before.filter(inWeek)),
      afterMin: sumDurations(after.filter(inWeek)),
    })
    if (check.phaseCapExceeded) {
      soft.push({ code: 'phase_load_cap', severity: 'soft', date: newDate, message: check.phaseCapExceeded })
    }
  }

  return { ok: hard.length === 0, hard: dedupe(hard), soft: dedupe(soft), after }
}

function dedupe(issues: RuleIssue[]): RuleIssue[] {
  const seen = new Set<string>()
  return issues.filter((i) => {
    const k = `${i.code}|${i.message}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}
