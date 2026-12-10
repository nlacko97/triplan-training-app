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
 *
 * `evaluateMove` is only for the athlete's own moves (week board drag, PUT
 * /api/plan/sessions/:id/move). There hard-day stacking is a SOFT warning that
 * names both sessions and days: the athlete decides. Only plan bounds and the
 * race-week growth cap block. AI-authored changes (coach policy, evaluateWeek)
 * call `detectStacking` themselves and still treat stacking as a violation.
 */
import type { BlockTarget, PlanSessionType, SessionBlock, SessionTarget } from './schemas/plan'
import { levelOfFraction, stepLevel, type StepLevel } from './workout/level'
import { parseWorkout } from './workout/parse'
import { resolveWorkout, type ResolvedStep } from './workout/resolve'
import type { SportSettings, WorkoutSport } from './workout/types'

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
  /** The author's own intensity label (e.g. a drafted week's `intensity`).
   *  When set it wins over the workout structure and the title. */
  intensityLabel?: Intensity | null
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

/*
 * How hard a session is, in this order:
 *   1. the author's `intensityLabel`, when given;
 *   2. the workout itself: `target.workoutText` (parsed + resolved with the
 *      shared workout grammar), else `target.structure.blocks`. Hard = at
 *      least HARD_WORK_SEC of work at or above threshold-ish targets (the
 *      same bar as `checkWorkout`); a structure with targets the rules can't
 *      judge without the athlete's thresholds (absolute watts or paces) is
 *      inconclusive unless it is already hard;
 *   3. the title and target labels (zone, intervals, pace, power) against
 *      HIGH_INTENSITY_REGEX.
 * The free-text `description` is never read: a note like "easy spin after
 * the hard swim" talks about another session.
 */

/** Work at or above threshold that makes a session hard (= `measuredIntensity`). */
export const HARD_WORK_SEC = 300
/** Work at or above tempo that makes a non-hard session moderate. */
export const MODERATE_WORK_SEC = 600
/** An untargeted step this short is a recovery; a longer one can't be judged. */
const UNTARGETED_EASY_SEC = 120

/** Threshold speeds (m/s) used only to estimate distance steps' durations. */
const ESTIMATE_THRESHOLD_SPEED: Record<WorkoutSport, number | null> = {
  run: 1000 / 285, // 4:45/km
  swim: 100 / 110, // 1:50/100 m
  bike: null,
}

type StructureLevel = Exclude<Intensity, 'rest'>

function labelBlob(s: RuleSession): string {
  return [
    s.title,
    s.target?.zone ?? '',
    s.target?.intervals ?? '',
    s.target?.pacePerKm ?? '',
    s.target?.power ?? '',
  ].join(' ')
}

function workoutSport(type: PlanSessionType): WorkoutSport | null {
  return type === 'run' || type === 'bike' || type === 'swim' ? type : null
}

/** Sum work seconds by level; `unknown` counts work the rules can't judge. */
type Tally = { hard: number; moderate: number; unknown: number; judged: number }

function verdict(t: Tally): StructureLevel | null {
  if (t.hard >= HARD_WORK_SEC) return 'hard'
  if (t.unknown > 0 || t.judged === 0) return null
  if (t.hard + t.moderate >= MODERATE_WORK_SEC) return 'moderate'
  return 'easy'
}

function addTo(t: Tally, level: StepLevel | null, sec: number): void {
  if (!(sec > 0)) return
  if (level === null) {
    t.unknown += sec
    return
  }
  t.judged += sec
  if (level === 'hard') t.hard += sec
  else if (level === 'moderate') t.moderate += sec
}

/** HR steps the shared rules can't resolve (no LTHR here): judge the spec itself. */
function hrSpecLevel(step: ResolvedStep['step']): StepLevel | null {
  const hr = step.hr
  if (!hr) return null
  const lo = Number(hr.value ?? hr.start)
  const hi = Number(hr.value ?? hr.end)
  const v = Math.max(lo, hi)
  if (!Number.isFinite(v)) return null
  if (hr.units === 'hr_zone') return v >= 4 ? 'hard' : v >= 3 ? 'moderate' : 'easy'
  const mid = (lo + hi) / 2
  // % of max HR → % of LTHR with LTHR ≈ 90 % of max.
  const fracLthr = hr.units === '%hr' ? mid / 100 / 0.9 : mid / 100
  return levelOfFraction('hr', fracLthr)
}

const ABSOLUTE_PACE = (u: string) => u !== '%pace' && u !== 'pace_zone'

function resolvedStepLevel(e: ResolvedStep): StepLevel | null {
  const st = e.step
  if (st.maxeffort) return 'hard'
  // Untargeted: a recovery or freeride; a long untargeted step can't be judged.
  if (!st.power && !st.hr && !st.pace) return st.freeride || e.duration <= UNTARGETED_EASY_SEC ? 'easy' : null
  // Absolute paces are resolved against an estimate-only threshold: don't trust them.
  if (e.primary === 'pace' && st.pace && ABSOLUTE_PACE(st.pace.units)) return null
  if (e.primary && e.intensity) return stepLevel(e)
  if (e.primary === 'hr' || (!e.primary && st.hr)) return hrSpecLevel(st)
  return null // absolute watts with no FTP, custom zones…
}

const textCache = new Map<string, StructureLevel | null>()

function workoutTextLevel(text: string, sport: WorkoutSport): StructureLevel | null {
  const key = `${sport}\n${text}`
  if (textCache.has(key)) return textCache.get(key)!
  let out: StructureLevel | null = null
  try {
    const parsed = parseWorkout(text, { sport })
    const pace = ESTIMATE_THRESHOLD_SPEED[sport]
    const settings: SportSettings = pace ? { thresholdPace: pace } : {}
    const r = resolveWorkout(parsed.doc, sport, settings)
    const t: Tally = { hard: 0, moderate: 0, unknown: 0, judged: 0 }
    for (const e of r.timeline) {
      if (e.step.warmup || e.step.cooldown || e.step.intensity === 'rest') continue
      addTo(t, resolvedStepLevel(e), e.duration)
    }
    out = verdict(t)
  } catch {
    out = null
  }
  if (textCache.size > 500) textCache.clear()
  textCache.set(key, out)
  return out
}

const MAX_LEVEL: Record<StepLevel, number> = { easy: 0, moderate: 1, hard: 2 }
const EASY_WORDS = /\b(easy|recovery|aerobic|endurance|z[12])\b/i

/** Level of one AI block / rep step from its target strings; null = can't tell. */
function blockTargetLevel(t: BlockTarget | undefined, label: string | undefined, sec: number): StepLevel | null {
  if (!t || !Object.values(t).some((v) => v !== undefined && v !== '')) {
    if (label && HIGH_INTENSITY_REGEX.test(label)) return 'hard'
    return sec <= UNTARGETED_EASY_SEC ? 'easy' : null
  }
  const found: StepLevel[] = []
  if (typeof t.rpe === 'number') found.push(t.rpe >= 7 ? 'hard' : t.rpe >= 5 ? 'moderate' : 'easy')
  const zones = [t.zone, t.heartRate, t.power, t.pace]
    .flatMap((x) => [...(x ?? '').matchAll(/\bz(?:one)?\s?([1-7])\b/gi)])
    .map((m) => Number(m[1]))
  if (zones.length) {
    const z = Math.max(...zones)
    found.push(z >= 4 ? 'hard' : z >= 3 ? 'moderate' : 'easy')
  }
  const pct = (t.power ?? '').match(/(\d{2,3})(?:\s*[-–]\s*(\d{2,3}))?\s*%/)
  if (pct) {
    const lo = Number(pct[1])
    const hi = Number(pct[2] ?? pct[1])
    found.push(levelOfFraction('power', (lo + hi) / 200))
  }
  if (found.length) return found.reduce((a, b) => (MAX_LEVEL[b] > MAX_LEVEL[a] ? b : a))
  const words = [t.zone, label, t.power, t.pace, t.heartRate].filter(Boolean).join(' ')
  if (HIGH_INTENSITY_REGEX.test(words)) return 'hard'
  if (MODERATE_REGEX.test(words)) return 'moderate'
  if (EASY_WORDS.test(words)) return 'easy'
  return null
}

const blocksCache = new WeakMap<SessionBlock[], StructureLevel | null>()

function blocksLevel(blocks: SessionBlock[]): StructureLevel | null {
  const hit = blocksCache.get(blocks)
  if (hit !== undefined) return hit
  const t: Tally = { hard: 0, moderate: 0, unknown: 0, judged: 0 }
  for (const b of blocks) {
    if (b.kind === 'warmup' || b.kind === 'cooldown' || b.kind === 'rest') continue
    if (b.reps) {
      for (const st of b.reps.steps) {
        // An untargeted step inside a set is its recovery.
        const level = st.target ? blockTargetLevel(st.target, st.label, st.durationMin * 60) : 'easy'
        addTo(t, level, st.durationMin * 60 * b.reps.count)
      }
    } else {
      addTo(t, blockTargetLevel(b.target, b.label, b.durationMin * 60), b.durationMin * 60)
    }
  }
  const out = verdict(t)
  blocksCache.set(blocks, out)
  return out
}

/** Intensity from the workout structure; null when there is none or it can't be judged. */
export function structureIntensity(s: RuleSession): StructureLevel | null {
  const sport = workoutSport(s.type)
  const text = s.target?.workoutText?.trim()
  if (sport && text) {
    const level = workoutTextLevel(text, sport)
    if (level) return level
  }
  const blocks = s.target?.structure?.blocks
  if (blocks?.length) return blocksLevel(blocks)
  return null
}

/** Intensity ignoring the rest / test special cases. */
function sessionLevel(s: RuleSession): StructureLevel {
  if (s.intensityLabel && s.intensityLabel !== 'rest') return s.intensityLabel
  const structured = structureIntensity(s)
  if (structured) return s.type === 'brick' && structured === 'easy' ? 'moderate' : structured
  const blob = labelBlob(s)
  if (HIGH_INTENSITY_REGEX.test(blob)) return 'hard'
  if (s.type === 'brick' || MODERATE_REGEX.test(blob)) return 'moderate'
  return 'easy'
}

/** Policy-engine definition of a high-intensity ("hard") session. */
export function isHighIntensity(s: RuleSession): boolean {
  if (s.type === 'rest' || s.type === 'test') return false
  if (s.intensityLabel === 'rest') return false
  return sessionLevel(s) === 'hard'
}

/** Finer-grained classification used for load weighting. `hard` is exactly
 *  `isHighIntensity` (plus tests, which are always hard for load), so the two
 *  never disagree. */
export function classifyIntensity(s: RuleSession): Intensity {
  if (s.type === 'rest' || s.intensityLabel === 'rest') return 'rest'
  if (s.type === 'test') return 'hard'
  return sessionLevel(s)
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
 * Simulate the athlete moving one session to `newDate` and report which rules
 * it trips. Stacking is evaluated "newly introduced" exactly as the policy
 * engine does, so a week that already had back-to-back hard days isn't blamed
 * on an unrelated move, but here it is a soft warning (`STACKING_CODES`), e.g.
 * "Wed: VO2 30/15s makes 2 hard days in a row (Thu: Coach swim)". Hard (422):
 * outside the plan dates, race week growing past its cap.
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

  /* Hard-day stacking: a warning, not a block. The athlete decides; the coach
   * policy and evaluateWeek (AI-authored changes) still treat it as a violation. */
  const movingIsHard = isHighIntensity(moving)
  if (movingIsHard) {
    const beforeHi = before.filter(isHighIntensity).map((s) => s.scheduledDate)
    const afterHardSessions = after.filter(isHighIntensity)
    const afterHi = afterHardSessions.map((s) => s.scheduledDate)
    const hardOn = (d: string) => afterHardSessions.filter((s) => s.scheduledDate === d && s.id !== moving.id)
    const where = `${weekdayShort(newDate)}: ${shortTitle(moving.title)}`
    const issues = detectStacking(beforeHi, afterHi)
    for (const issue of issues) {
      if (issue.kind !== 'same_day' || issue.dates[0] !== newDate) continue
      soft.push({
        code: 'hard_same_day',
        severity: 'soft',
        date: newDate,
        message: `${where} makes ${issue.count} hard sessions that day (with ${titles(hardOn(newDate))})`,
      })
    }
    // Only blame this move when one side of a new pair is the new date.
    if (issues.some((i) => i.kind === 'consecutive' && i.dates.includes(newDate))) {
      const days = new Set(afterHi)
      const streak: string[] = [newDate]
      for (let d = addDaysIso(newDate, -1); days.has(d); d = addDaysIso(d, -1)) streak.unshift(d)
      for (let d = addDaysIso(newDate, 1); days.has(d); d = addDaysIso(d, 1)) streak.push(d)
      const others = streak
        .filter((d) => d !== newDate)
        .map((d) => `${weekdayShort(d)}: ${titles(hardOn(d))}`)
        .join(' · ')
      soft.push({
        code: 'hard_consecutive',
        severity: 'soft',
        date: newDate,
        message: `${where} makes ${streak.length} hard days in a row (${others})`,
      })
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

/** "VO2 30/15s: 3 × 13×(30″ …)" → "VO2 30/15s"; long titles are cut at a word. */
function shortTitle(title: string): string {
  const head = title.split(':')[0]!.trim()
  const t = head.length >= 4 ? head : title.trim()
  if (t.length <= 40) return t
  const cut = t.slice(0, 40)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : 40)}…`
}

function titles(sessions: RuleSession[]): string {
  return sessions.map((s) => shortTitle(s.title)).join(' + ') || 'a hard session'
}

/** Issues the board shows after the move instead of asking first (hard-day stacking). */
export const STACKING_CODES: ReadonlySet<RuleIssue['code']> = new Set(['hard_same_day', 'hard_consecutive'])

function dedupe(issues: RuleIssue[]): RuleIssue[] {
  const seen = new Set<string>()
  return issues.filter((i) => {
    const k = `${i.code}|${i.message}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}
