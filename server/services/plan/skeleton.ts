import type {
  PeriodizationModel,
  PlanGenerationInput,
  PlanPhase,
  RacePriority,
} from '~~/shared/schemas/plan'
import { differenceInCalendarDays, parseISO } from './date'
import type { TrainingHistorySummary } from './history'

/**
 * Deterministic outline construction. Replaces the LLM outline pass for the
 * structural side of the plan — phase, hoursTarget, deload flags, recovery
 * placement after races. The LLM is no longer trusted to put the deload week
 * in the right place or to mandate a recovery week after a B/C race; both are
 * computed here.
 *
 * The LLM still drives session content (Pass B in generator.ts) — but it
 * receives the per-week race context this module pre-computes, so it can stop
 * writing "upcoming Olympic" on the week after the Olympic.
 */

export type WeekRaceInfo = {
  raceId: number
  name: string
  priority: RacePriority
}

export type WeekRaceContext = {
  /** Races whose race-week is THIS week. Multiple is unusual but legal. */
  racesThisWeek: Array<WeekRaceInfo & { dayOfWeek: number }>
  /** Races already raced before the start of this week, most recent last. */
  racesBefore: Array<WeekRaceInfo & { daysAgo: number; weekNumber: number }>
  /** Future races, soonest first. */
  racesAhead: Array<WeekRaceInfo & { weeksAway: number; weekNumber: number }>
}

export type OutlineSkeletonWeek = {
  weekNumber: number
  phase: PlanPhase
  hoursTarget: number
  isDeload: boolean
  isRaceWeek: boolean
  focus: string
  notes: string | null
  raceContext: WeekRaceContext
}

export type SkeletonInputRace = {
  id: number
  name: string
  raceDate: string
  priority: RacePriority
}

/* ─────────────────────────── Phase volume model ─────────────────────────── */

const PHASE_HOURS_MULTIPLIER: Record<PlanPhase, number> = {
  base: 0.85,
  build: 1.0,
  peak: 1.15,
  taper: 0.5,
  race: 0.4,
  recovery: 0.55,
}

const DELOAD_MULTIPLIER = 0.65

/**
 * Number of weeks in a full periodisation cycle. Deload lands on the LAST
 * week of each cycle within the build phase. `linear` skips the deload
 * cadence — the athlete gets a gradual ramp instead.
 */
const PERIODISATION_CYCLE_WEEKS: Record<PeriodizationModel, number | null> = {
  three_build_one_deload: 4,
  two_build_one_deload: 3,
  four_build_one_deload: 5,
  linear: null,
}

/**
 * Number of base-phase weeks at the start of the plan, scaled to plan length —
 * a 40-week build deserves a longer aerobic base than an 8-week sharpener.
 * Only ever assigned to weeks not already claimed by peak/taper/race.
 */
function baseWeeksFor(weeksCount: number): number {
  if (weeksCount >= 24) return 4
  if (weeksCount >= 16) return 3
  return 2
}

/* ─────────────────────────── Public entry ──────────────────────────────── */

export function buildOutlineSkeleton(args: {
  input: PlanGenerationInput
  startDate: string // Monday, ISO
  weeksCount: number
  races: SkeletonInputRace[] // sorted by raceDate
  history?: TrainingHistorySummary | null
}): OutlineSkeletonWeek[] {
  const { input, startDate, weeksCount, races, history = null } = args
  const aRace = races.find((r) => r.priority === 'A')
  if (!aRace) {
    throw new Error('buildOutlineSkeleton: no A-priority race in races[]')
  }

  const start = parseISO(startDate)
  // Position each race on the week/day grid. Plan start is always a Monday,
  // so dayOfWeek follows ISO numbering: 1=Mon … 7=Sun.
  const positioned = races.map((r) => {
    const days = differenceInCalendarDays(parseISO(r.raceDate), start)
    const weekNumber = Math.floor(days / 7) + 1
    const dayOfWeek = (days % 7) + 1
    return { ...r, weekNumber, dayOfWeek, daysFromStart: days }
  })
  const aPosition = positioned.find((r) => r.priority === 'A')!

  // Phase + deload arrays, indexed by week-1.
  const phases: PlanPhase[] = Array.from({ length: weeksCount }, () => 'build')
  const isDeload: boolean[] = Array.from({ length: weeksCount }, () => false)

  // 1) Race weeks. Most specific assignment — wins over everything below.
  for (const r of positioned) {
    if (r.weekNumber >= 1 && r.weekNumber <= weeksCount) {
      phases[r.weekNumber - 1] = 'race'
    }
  }

  // 2) A-race taper + peak. Work backward from A; never overwrite a race week.
  if (aPosition.weekNumber - 1 >= 1) {
    const taperIdx = aPosition.weekNumber - 2
    if (phases[taperIdx] !== 'race') phases[taperIdx] = 'taper'
  }
  if (aPosition.weekNumber - 2 >= 1) {
    const peakIdx = aPosition.weekNumber - 3
    if (phases[peakIdx] !== 'race' && phases[peakIdx] !== 'taper') {
      phases[peakIdx] = 'peak'
    }
  }

  // 3) Recovery week after each race. Skip if the following week is already
  //    race/taper/peak (i.e. another race is close enough to override).
  for (const r of positioned) {
    const next = r.weekNumber + 1
    if (next < 1 || next > weeksCount) continue
    const nextPhase = phases[next - 1]
    if (nextPhase === 'race' || nextPhase === 'taper' || nextPhase === 'peak') continue
    phases[next - 1] = 'recovery'
  }

  // 4) Opening base weeks — only assign to weeks still marked 'build'. For very
  //    short plans where peak/taper occupy the first few weeks, base is
  //    effectively skipped.
  const baseWeeks = baseWeeksFor(weeksCount)
  for (let i = 0; i < Math.min(baseWeeks, weeksCount); i++) {
    if (phases[i] === 'build') phases[i] = 'base'
  }

  // 5) Periodisation deload cadence. Mark `isDeload` on every Nth contiguous
  //    build week, where N is the cycle length. The counter resets whenever
  //    we cross a non-build phase (race/taper/peak/recovery/base) — keeps the
  //    cadence intuitive across multi-race plans.
  const cycle = PERIODISATION_CYCLE_WEEKS[input.periodization]
  if (cycle !== null) {
    let counter = 0
    for (let i = 0; i < weeksCount; i++) {
      if (phases[i] !== 'build') {
        counter = 0
        continue
      }
      counter += 1
      if (counter === cycle) {
        isDeload[i] = true
        counter = 0
      }
    }
  }

  // 5b) Recent-race recovery. If the athlete raced shortly before the plan
  //     starts (from synced history, not the plan's target races), open with a
  //     recovery week regardless of what the periodisation skeleton chose —
  //     unless week 1 is itself a race/taper/peak (a race that close overrides).
  if (history && shouldOpenWithRecovery(history, startDate)) {
    const first = phases[0]
    if (first === 'base' || first === 'build') phases[0] = 'recovery'
  }

  // 6) Materialise final shape with race context + templated copy. Base-phase
  //    weeks may carry a silent volume ramp when history shows the athlete is
  //    training well below the requested target.
  const target = input.weeklyHoursTarget
  const baseRamp = computeBaseRamp({ phases, target, history })
  const out: OutlineSkeletonWeek[] = []
  for (let i = 0; i < weeksCount; i++) {
    const weekNumber = i + 1
    const phase = phases[i]!
    const deload = isDeload[i]!
    const rampedHours = baseRamp.get(i)
    const hoursTarget =
      rampedHours !== undefined
        ? rampedHours
        : round1(target * (deload ? DELOAD_MULTIPLIER : PHASE_HOURS_MULTIPLIER[phase]))

    const raceContext = buildRaceContext(weekNumber, positioned)
    const focus = renderFocus(phase, deload, raceContext)
    const notes = renderNotes(phase, deload, raceContext)

    out.push({
      weekNumber,
      phase,
      hoursTarget,
      isDeload: deload,
      isRaceWeek: phase === 'race',
      focus,
      notes,
      raceContext,
    })
  }
  return out
}

/**
 * The week diagnostic tests belong in: the first non-deload base or build week.
 * That keeps all-out test efforts out of recovery/race/taper weeks — including
 * the recovery week the skeleton opens with after a recent race. Returns null
 * when the plan has no such week (e.g. a 2-week crash plan that's all taper +
 * race), in which case the caller skips tests entirely.
 */
export function pickDiagnosticWeek(weeks: OutlineSkeletonWeek[]): number | null {
  const week = weeks.find(
    (w) => w.phase === 'base' || (w.phase === 'build' && !w.isDeload),
  )
  return week?.weekNumber ?? null
}

/* ─────────────────────────── History-driven shaping ─────────────────────── */

/**
 * Whether the requested volume is far enough above demonstrated history that we
 * should ramp into it through the base phase rather than starting at target.
 */
export function shouldRampVolume(
  history: TrainingHistorySummary | null,
  target: number,
): boolean {
  if (!history) return false
  const avg = history.weekly.avgHours
  return avg > 0 && avg < round1(target * PHASE_HOURS_MULTIPLIER.base)
}

/**
 * Ramp base-phase weeks from the athlete's recent baseline up to the requested
 * target, so the build phase starts at full target without a volume shock.
 * Returns a map of weekIndex → hoursTarget for the base weeks it overrides;
 * empty when no ramp is warranted.
 */
function computeBaseRamp(args: {
  phases: PlanPhase[]
  target: number
  history: TrainingHistorySummary | null
}): Map<number, number> {
  const { phases, target, history } = args
  const result = new Map<number, number>()
  if (!shouldRampVolume(history, target)) return result

  const baseIdxs = phases
    .map((p, i) => ({ p, i }))
    .filter((x) => x.p === 'base')
    .map((x) => x.i)
  if (baseIdxs.length === 0) return result

  const avg = history!.weekly.avgHours
  // Don't start the ramp absurdly low even if history is very light.
  const rampStart = clamp(avg, target * 0.5, round1(target * PHASE_HOURS_MULTIPLIER.base))
  const count = baseIdxs.length

  baseIdxs.forEach((weekIdx, order) => {
    const hrs =
      count === 1
        ? Math.min(target, rampStart * 1.15)
        : rampStart + (target - rampStart) * (order / (count - 1))
    result.set(weekIdx, round1(hrs))
  })
  return result
}

/**
 * True when a synced race sits close enough before the plan start that the
 * athlete should open in recovery. Longer races warrant a longer post-race
 * window.
 */
function shouldOpenWithRecovery(
  history: TrainingHistorySummary,
  startDate: string,
): boolean {
  const planStart = parseISO(startDate)
  for (const r of history.recentRaces) {
    const daysBefore = differenceInCalendarDays(planStart, parseISO(r.date))
    if (daysBefore < 0) continue
    const longRace = r.durationMin >= 180
    if (daysBefore <= 14 || (longRace && daysBefore <= 28)) return true
  }
  return false
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value))
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

/* ─────────────────────────── Race-context helpers ───────────────────────── */

type Positioned = SkeletonInputRace & {
  weekNumber: number
  dayOfWeek: number
  daysFromStart: number
}

function buildRaceContext(weekNumber: number, races: Positioned[]): WeekRaceContext {
  const racesThisWeek = races
    .filter((r) => r.weekNumber === weekNumber)
    .map((r) => ({ raceId: r.id, name: r.name, priority: r.priority, dayOfWeek: r.dayOfWeek }))

  // Days from Monday of `weekNumber` back to the race date.
  const weekStartDay = (weekNumber - 1) * 7
  const racesBefore = races
    .filter((r) => r.weekNumber < weekNumber)
    .map((r) => ({
      raceId: r.id,
      name: r.name,
      priority: r.priority,
      daysAgo: weekStartDay - r.daysFromStart,
      weekNumber: r.weekNumber,
    }))
    .sort((a, b) => a.daysAgo - b.daysAgo) // smallest daysAgo = freshest, first

  const racesAhead = races
    .filter((r) => r.weekNumber > weekNumber)
    .map((r) => ({
      raceId: r.id,
      name: r.name,
      priority: r.priority,
      weeksAway: r.weekNumber - weekNumber,
      weekNumber: r.weekNumber,
    }))
    .sort((a, b) => a.weeksAway - b.weeksAway)

  return { racesThisWeek, racesBefore, racesAhead }
}

/* ─────────────────────────── Templated copy ─────────────────────────────── */

function renderFocus(
  phase: PlanPhase,
  deload: boolean,
  ctx: WeekRaceContext,
): string {
  if (ctx.racesThisWeek.length > 0) {
    const r = ctx.racesThisWeek[0]!
    return `Race week: ${r.name} (${r.priority})`
  }

  const lastRace = ctx.racesBefore[0] // freshest race in the past
  const nextRace = ctx.racesAhead[0]

  if (phase === 'recovery') {
    if (lastRace && lastRace.daysAgo <= 10) {
      return `Recovery after ${lastRace.name}`
    }
    return 'Recovery week'
  }

  if (phase === 'taper') {
    return nextRace
      ? `Taper into ${nextRace.name}`
      : 'Taper week'
  }

  if (phase === 'peak') {
    return nextRace
      ? `Peak load — ${nextRace.weeksAway} weeks to ${nextRace.name}`
      : 'Peak load week'
  }

  if (phase === 'base') {
    return nextRace
      ? `Aerobic base — ${nextRace.weeksAway} weeks to ${nextRace.name}`
      : 'Aerobic base'
  }

  // build
  if (deload) {
    return nextRace
      ? `Deload — ${nextRace.weeksAway} weeks to ${nextRace.name}`
      : 'Deload'
  }
  return nextRace
    ? `Build block — ${nextRace.weeksAway} weeks to ${nextRace.name}`
    : 'Build block'
}

function renderNotes(
  phase: PlanPhase,
  deload: boolean,
  ctx: WeekRaceContext,
): string | null {
  if (phase === 'race') {
    const r = ctx.racesThisWeek[0]
    return r
      ? `Light openers early in the week, race execution on day ${r.dayOfWeek}.`
      : 'Light openers, race execution.'
  }
  if (phase === 'taper') {
    return 'Volume down ~50% with short race-pace touches — stay sharp without accumulating fatigue.'
  }
  if (phase === 'peak') {
    return 'Heaviest week of the block — biggest long ride / long run plus race-specific intensity.'
  }
  if (phase === 'recovery') {
    const lastRace = ctx.racesBefore[0]
    if (lastRace && lastRace.daysAgo <= 10) {
      return 'Easy aerobic only and mobility work; let the legs come back before the next build.'
    }
    return 'Easy aerobic only; reset before resuming load.'
  }
  if (deload) {
    return 'Volume pulled back ~35% to absorb the prior build before the next progression.'
  }
  if (phase === 'base') {
    return 'Aerobic engine and movement quality — keep intensity in check, build consistency.'
  }
  return null
}

/* ─────────────────────────── Templated summary ──────────────────────────── */

/**
 * Replaces the LLM-written summary. Deterministic and short — UI can dress it
 * up later if we want richer prose.
 */
export function renderPlanSummary(args: {
  weeks: OutlineSkeletonWeek[]
  races: SkeletonInputRace[]
  periodization: PeriodizationModel
  weeklyHoursTarget: number
}): string {
  const { weeks, races, periodization, weeklyHoursTarget } = args
  const aRace = races.find((r) => r.priority === 'A')!
  const supportingRaces = races.filter((r) => r.priority !== 'A')
  const supportingPart = supportingRaces.length
    ? ` with ${supportingRaces.length} supporting race${supportingRaces.length > 1 ? 's' : ''}`
    : ''
  const peakWeek = weeks.find((w) => w.phase === 'peak')?.weekNumber
  const peakClause = peakWeek ? ` Peak load lands week ${peakWeek}.` : ''
  return (
    `${weeks.length}-week plan into ${aRace.name}${supportingPart}, ` +
    `${periodizationLabel(periodization)} at ~${weeklyHoursTarget}h/week. ` +
    `Mandatory recovery week follows every race; taper begins the week before the A race.${peakClause}`
  )
}

function periodizationLabel(p: PeriodizationModel): string {
  switch (p) {
    case 'three_build_one_deload':
      return '3:1 periodisation'
    case 'two_build_one_deload':
      return '2:1 periodisation'
    case 'four_build_one_deload':
      return '4:1 periodisation'
    case 'linear':
      return 'linear progression'
  }
}
