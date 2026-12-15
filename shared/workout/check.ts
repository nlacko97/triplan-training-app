import { parseWorkout } from './parse'
import { DEFAULT_PACE_ZONES, DEFAULT_POWER_ZONES, resolveWorkout, type ResolvedStep, type ResolvedWorkout } from './resolve'
import { HR_TARGET_MIN_SEC, stepLevel } from './level'
import { serializeWorkout } from './serialize'
import {
  BLANK_STEP,
  specToDoc,
  workoutSpecSchema,
  type SpecMainItem,
  type SpecStep,
  type SpecTarget,
  type SpecTargetUnit,
  type WorkoutSpec,
} from './spec'
import type { SportSettings, WorkoutSport } from './types'

/**
 * Check a workout spec against the athlete and the session it's for, fix what
 * can be fixed without judgement, and report the rest.
 *
 * Fixed automatically (listed in `fixes`):
 * - lengths: rounded (whole seconds; 25 m pool lengths, 10 m on the run);
 * - targets: ranges ordered, zones and values clamped to sane bounds, zone
 *   targets the athlete has no zones for turned into % targets, HR dropped
 *   from swims (wrist HR doesn't work in the pool), cadence and ramps kept
 *   to the bike;
 * - swim rests: an untargeted timed swim step is a rest, and only
 *   `intensity=rest` makes it one on Garmin; rests carry no target;
 * - heart rate off short recoveries: the jog or spin between reps (an easy
 *   step after the first in a repeat, under `HR_TARGET_MIN_SEC`) gets an easy
 *   pace band instead (run: Z1–Z2 pace, so only jogging too fast is off
 *   target) or 45–55 % FTP (bike);
 * - a one-rep repeat flattened;
 * - a quality session given an easy warmup / cooldown when it has none;
 * - the total fitted to the session length by stretching the steady steps
 *   (or the main repeat's count).
 *
 * Left to the author (in `problems`, `ok: false`): anything that needs a
 * coaching decision or can't be resolved from the athlete's settings, such as
 * a power target on a run, a % FTP target with no FTP, a hard set in a session
 * planned as easy, a short rep held to a heart rate (it lags: use pace or
 * power), or a length that still doesn't fit.
 *
 * The returned `text` is always serialized from the fixed spec, so it parses
 * the way intervals.icu reads it.
 */

export type WorkoutIntent = 'recovery' | 'easy' | 'moderate' | 'hard'

export type CheckContext = {
  sport: WorkoutSport
  /** The athlete's intervals.icu settings for this sport (they resolve the device targets). */
  settings: SportSettings
  zoneCounts?: { power?: number; hr?: number; pace?: number }
  /** Session length to hit, in seconds. */
  targetSeconds?: number | null
  intent?: WorkoutIntent | null
  /**
   * The athlete's own thresholds (the app's: CSS, run threshold, FTP, LTHR),
   * used only to judge how hard a step is. intervals.icu can lag behind (a
   * swim threshold of 2:00 makes a 2:04 aerobic swim "threshold"), and the
   * device targets still come from `settings`.
   */
  measure?: SportSettings | null
}

export type CheckNote = { path: string; message: string }

export type CheckSummary = {
  seconds: number
  metres: number
  load: number | null
  /** Main-set time at or above threshold-ish intensity. */
  hardSeconds: number
  /** True when part of the length is estimated from distance. */
  estimated: boolean
}

export type CheckResult = {
  ok: boolean
  spec: WorkoutSpec
  text: string
  fixes: CheckNote[]
  problems: CheckNote[]
  summary: CheckSummary
}

const SPORT_UNITS: Record<WorkoutSport, SpecTargetUnit[]> = {
  bike: ['pct_ftp', 'watts', 'power_zone', 'pct_lthr', 'pct_max_hr', 'hr_zone'],
  run: ['pct_threshold_pace', 'pace', 'pace_zone', 'pct_lthr', 'pct_max_hr', 'hr_zone'],
  swim: ['pct_threshold_pace', 'pace', 'pace_zone'],
}
const HR_UNITS = new Set<SpecTargetUnit>(['pct_lthr', 'pct_max_hr', 'hr_zone'])
const ZONE_UNITS = new Set<SpecTargetUnit>(['power_zone', 'hr_zone', 'pace_zone'])

const MAX_SECONDS = 6 * 3600
const MAX_METRES: Record<WorkoutSport, number> = { swim: 10_000, run: 60_000, bike: 300_000 }
const METRE_STEP: Record<WorkoutSport, number> = { swim: 25, run: 10, bike: 100 }
const MAX_REPS = 50
/** More lines than this is unreadable on a watch: use repeats. */
const MAX_LINES = 50


const unitLabel: Record<SpecTargetUnit, string> = {
  pct_ftp: '% FTP',
  watts: 'W',
  power_zone: 'power zone',
  pct_lthr: '% LTHR',
  pct_max_hr: '% max HR',
  hr_zone: 'HR zone',
  pct_threshold_pace: '% threshold pace',
  pace: 'pace',
  pace_zone: 'pace zone',
}

function bounds(unit: SpecTargetUnit, ctx: CheckContext): [number, number] | null {
  const ftp = ctx.settings.ftp
  switch (unit) {
    case 'pct_ftp':
      return [30, 200]
    case 'watts':
      return ftp ? [Math.round(ftp * 0.3), Math.round(ftp * 2)] : [50, 1500]
    case 'pct_lthr':
      return [50, 110]
    case 'pct_max_hr':
      return [50, 100]
    case 'pct_threshold_pace':
      return ctx.sport === 'swim' ? [60, 115] : [50, 130]
    case 'pace':
      return ctx.sport === 'swim' ? [60, 240] : [150, 600]
    default:
      return null
  }
}

function zoneCount(unit: SpecTargetUnit, ctx: CheckContext): number {
  const s = ctx.settings
  if (unit === 'power_zone') return ctx.zoneCounts?.power ?? (s.powerZones?.length || 7)
  if (unit === 'hr_zone') return ctx.zoneCounts?.hr ?? (s.hrZones?.length || 7)
  return ctx.zoneCounts?.pace ?? (s.paceZones?.length || 7)
}

/** % bounds of 1-based zones a..b from a list of upper bounds (open top → +10 %). */
function zonePct(zones: number[], a: number, b: number): [number, number] {
  const hi = (k: number) => (zones[k - 1]! >= 999 ? zones[k - 2]! * 1.1 : zones[k - 1]!)
  const lo = (k: number) => (k === 1 ? 0.8 * zones[0]! : zones[k - 2]!)
  return [Math.round(lo(a) * 10) / 10, Math.round(hi(b) * 10) / 10]
}

const round = (v: number, step: number) => Math.round(v / step) * step

/** Seconds rounded to what a person would write: whole minutes from 10 min, 15 s from 2 min. */
function niceSeconds(s: number): number {
  if (s >= 600) return round(s, 60)
  if (s >= 120) return round(s, 15)
  return Math.max(5, round(s, 5))
}

function fmtMin(sec: number): string {
  return `${Math.round(sec / 60)} min`
}

/* ───────────────────────── step-level checks ───────────────────────── */

function checkTarget(t: SpecTarget, path: string, ctx: CheckContext, fixes: CheckNote[], problems: CheckNote[]): SpecTarget | null {
  const s = ctx.settings
  const note = (message: string) => fixes.push({ path, message })
  const problem = (message: string) => problems.push({ path, message })

  // Problems that make a target meaningless also drop it, so the text stays
  // valid while the author fixes the spec.
  if (!Number.isFinite(t.low) || (t.high !== null && !Number.isFinite(t.high))) {
    problem('Target values must be numbers.')
    return null
  }
  if (!SPORT_UNITS[ctx.sport].includes(t.unit)) {
    if (ctx.sport === 'swim' && HR_UNITS.has(t.unit)) {
      note('Dropped the HR target: wrist HR is unreliable in the pool. Use pace.')
      return null
    }
    problem(
      `${unitLabel[t.unit]} targets don't work for a ${ctx.sport}. Use ${SPORT_UNITS[ctx.sport].map((u) => unitLabel[u]).join(', ')}.`,
    )
    return null
  }

  let low = t.low
  let high = t.high === null || t.high === t.low ? null : t.high
  if (high !== null && high < low) {
    ;[low, high] = [high, low]
  }
  let unit = t.unit

  // Zone targets: whole zones within the athlete's zone count; no zones → % target.
  if (ZONE_UNITS.has(unit)) {
    const n = zoneCount(unit, ctx)
    const fit = (z: number) => Math.min(n, Math.max(1, Math.round(z)))
    if (fit(low) !== low || (high !== null && fit(high) !== high)) {
      note(`Zone ${low}${high !== null ? `–${high}` : ''} isn't one of the ${n} zones; clamped.`)
      low = fit(low)
      high = high !== null ? fit(high) : null
      if (high === low) high = null
    }
    const label = `Z${low}${high !== null ? `-Z${high}` : ''}`
    if (unit === 'power_zone' && !s.powerZones?.length) {
      ;[low, high] = zonePct(DEFAULT_POWER_ZONES, low, high ?? low)
      unit = 'pct_ftp'
      note(`No power zones on intervals.icu: wrote ${label} as ${low}–${high}% FTP.`)
    } else if (unit === 'pace_zone' && !s.paceZones?.length) {
      ;[low, high] = zonePct(DEFAULT_PACE_ZONES, low, high ?? low)
      unit = 'pct_threshold_pace'
      note(`No ${ctx.sport} pace zones on intervals.icu: wrote ${label} as ${low}–${high}% threshold pace.`)
    } else if (unit === 'hr_zone' && !s.hrZones?.length) {
      problem(`No HR zones on intervals.icu for ${ctx.sport}: use % LTHR or another target.`)
    }
  }

  // The target must be resolvable from the athlete's settings, or the watch gets nothing useful.
  const missing =
    (unit === 'pct_ftp' || unit === 'power_zone') && !s.ftp
      ? 'FTP'
      : unit === 'pct_lthr' && !s.lthr
        ? 'LTHR'
        : unit === 'pct_max_hr' && !s.maxHr
          ? 'max HR'
          : (unit === 'pct_threshold_pace' || unit === 'pace_zone') && !s.thresholdPace
            ? 'threshold pace'
            : null
  if (missing) problem(`No ${missing} on intervals.icu for ${ctx.sport}, so a ${unitLabel[unit]} target can't be resolved.`)

  const b = bounds(unit, ctx)
  if (b) {
    const clamp = (v: number) => Math.min(b[1], Math.max(b[0], v))
    if (clamp(low) !== low || (high !== null && clamp(high) !== high)) {
      note(`${unitLabel[unit]} ${low}${high !== null ? `–${high}` : ''} is outside ${b[0]}–${b[1]}; clamped.`)
      low = clamp(low)
      high = high !== null ? clamp(high) : null
      if (high === low) high = null
    }
  }
  if (unit === 'watts' || unit === 'pace') {
    low = Math.round(low)
    high = high !== null ? Math.round(high) : null
  }
  return { unit, low, high }
}

function checkStep(step: SpecStep, path: string, ctx: CheckContext, fixes: CheckNote[], problems: CheckNote[]): SpecStep {
  const out: SpecStep = { ...step }
  const note = (message: string) => fixes.push({ path, message })

  if (out.seconds !== null && !(out.seconds > 0)) out.seconds = null
  if (out.metres !== null && !(out.metres > 0)) out.metres = null
  if (out.seconds !== null && out.metres !== null) {
    if (ctx.sport === 'swim') out.seconds = null
    else out.metres = null
    note(`Had both a time and a distance; kept the ${ctx.sport === 'swim' ? 'distance' : 'time'}.`)
  }
  if (out.seconds === null && out.metres === null && !out.lap_button) {
    problems.push({ path, message: 'Step has no length (seconds or metres).' })
  }
  if (out.seconds === null && out.metres === null && out.lap_button) {
    // intervals needs a length even for lap-button steps; it's the fallback on the watch.
    out.seconds = 600
    note('Lap-button step had no length; gave it 10 min as the fallback.')
  }
  if (out.seconds !== null) {
    out.seconds = Math.round(out.seconds)
    if (out.seconds < 5 || out.seconds > MAX_SECONDS) {
      problems.push({ path, message: `Step length ${out.seconds}s is outside 5 s – 6 h.` })
    }
  }
  if (out.metres !== null) {
    const unit = METRE_STEP[ctx.sport]
    const r = Math.max(unit, round(out.metres, unit))
    if (r !== out.metres) {
      note(`Rounded ${out.metres} m to ${r} m${ctx.sport === 'swim' ? ' (25 m pool lengths)' : ''}.`)
      out.metres = r
    }
    if (out.metres > MAX_METRES[ctx.sport]) {
      problems.push({ path, message: `Step distance ${out.metres} m is too long for one ${ctx.sport} step.` })
    }
  }

  if (out.target) out.target = checkTarget(out.target, path, ctx, fixes, problems)

  if (ctx.sport === 'swim' && !out.rest && out.seconds !== null && !out.target && !out.max_effort && !out.lap_button) {
    out.rest = true
    note('Marked the timed step as rest, so Garmin treats it as rest and not swimming.')
  }
  if (out.rest && (out.target || out.max_effort)) {
    out.target = null
    out.max_effort = false
    note('Rest steps carry no target; dropped it.')
  }

  if (out.cadence_rpm) {
    if (ctx.sport !== 'bike') {
      out.cadence_rpm = null
      note('Dropped the cadence target: cadence targets are bike only.')
    } else {
      const c = (v: number) => Math.min(130, Math.max(50, Math.round(v)))
      const lo = c(out.cadence_rpm.low)
      const hi = out.cadence_rpm.high === null ? null : c(out.cadence_rpm.high)
      out.cadence_rpm = { low: Math.min(lo, hi ?? lo), high: hi === null || hi === lo ? null : Math.max(lo, hi) }
    }
  }
  if (out.ramp && (ctx.sport !== 'bike' || !out.target || out.target.high === null)) {
    out.ramp = false
    note(ctx.sport !== 'bike' ? 'Dropped the ramp: ramps are bike only.' : 'Dropped the ramp: it needs a target range (low → high).')
  }
  if (out.cue) {
    // "press lap" anywhere on the line makes intervals end the step on a lap press.
    const cue = out.cue.replace(/press\s+lap/gi, 'lap').replace(/\s+/g, ' ').trim().slice(0, 40)
    out.cue = cue || null
  }
  return out
}

/* ───────────────────────── whole-workout checks ───────────────────────── */

function easyStep(ctx: CheckContext, phase: 'warmup' | 'cooldown'): SpecStep {
  const s = ctx.settings
  const step: SpecStep = { ...BLANK_STEP, cue: phase === 'warmup' ? 'Warm up' : 'Cool down' }
  if (ctx.sport === 'swim') {
    step.metres = phase === 'warmup' ? 300 : 100
    if (s.thresholdPace) step.target = { unit: 'pct_threshold_pace', low: 80, high: 88 }
    return step
  }
  step.seconds = phase === 'warmup' ? 600 : 300
  if (ctx.sport === 'bike' && s.ftp) step.target = { unit: 'pct_ftp', low: 50, high: 65 }
  else if (s.hrZones?.length && (s.lthr || s.maxHr)) step.target = { unit: 'hr_zone', low: 1, high: 2 }
  else if (ctx.sport === 'run' && s.thresholdPace) step.target = { unit: 'pct_threshold_pace', low: 75, high: 85 }
  return step
}

function resolveSpec(spec: WorkoutSpec, ctx: CheckContext): ResolvedWorkout {
  return resolveWorkout(specToDoc(spec, ctx.sport), ctx.sport, ctx.settings)
}

/** `settings` with the athlete's own thresholds where the app has them, for judging intensity. */
export function measureSettings(ctx: Pick<CheckContext, 'settings' | 'measure'>): SportSettings {
  const m = ctx.measure
  if (!m) return ctx.settings
  return {
    ...ctx.settings,
    ftp: m.ftp ?? ctx.settings.ftp,
    lthr: m.lthr ?? ctx.settings.lthr,
    thresholdPace: m.thresholdPace ?? ctx.settings.thresholdPace,
  }
}

/** Resolved against the athlete's own thresholds: only for intensity levels, never for device text. */
function resolveForLevels(spec: WorkoutSpec, ctx: CheckContext): ResolvedWorkout {
  return resolveWorkout(specToDoc(spec, ctx.sport), ctx.sport, measureSettings(ctx))
}

/** First timeline entry per doc path (`"3"` or `"3.1"`) and seconds per top-level index. */
function byPath(r: ResolvedWorkout): { step: Map<string, ResolvedStep>; top: Map<number, number> } {
  const step = new Map<string, ResolvedStep>()
  const top = new Map<number, number>()
  for (const e of r.timeline) {
    const k = e.path.join('.')
    if (!step.has(k)) step.set(k, e)
    top.set(e.path[0]!, (top.get(e.path[0]!) ?? 0) + e.duration)
  }
  return { step, top }
}

/**
 * Heart rate on short main-set steps (see `HR_TARGET_MIN_SEC`): it lags the
 * effort and stays high through short recoveries, so an HR band there is
 * either unreachable (the jog after a hard rep) or late (a 3-min rep). Easy
 * steps after the first in a repeat are recoveries and are fixed here; short
 * moderate or hard steps held to HR are reported, since swapping in a pace or
 * power is a coaching decision.
 */
function checkShortHr(spec: WorkoutSpec, ctx: CheckContext, fixes: CheckNote[], problems: CheckNote[]): void {
  if (ctx.sport === 'swim') return
  const isHr = (s: SpecStep) => !!s.target && HR_UNITS.has(s.target.unit)
  if (!spec.main.some((m) => (m.kind === 'repeat' ? m.steps.some(isHr) : isHr(m)))) return
  const { step: secs } = byPath(resolveSpec(spec, ctx))
  const { step: lv } = byPath(resolveForLevels(spec, ctx))
  const w = spec.warmup.length
  spec.main.forEach((m, i) => {
    const items =
      m.kind === 'repeat'
        ? m.steps.map((s, j) => ({ s, key: `${w + i}.${j}`, path: `main[${i}].steps[${j}]`, recovery: j > 0 }))
        : [{ s: m as SpecStep, key: `${w + i}`, path: `main[${i}]`, recovery: false }]
    for (const it of items) {
      const dur = secs.get(it.key)?.duration ?? 0
      if (!isHr(it.s) || !(dur > 0) || dur >= HR_TARGET_MIN_SEC) continue
      const e = lv.get(it.key)
      const level = e ? stepLevel(e) : 'easy'
      if (it.recovery && level === 'easy') {
        if (ctx.sport === 'bike' && ctx.settings.ftp) {
          it.s.target = { unit: 'pct_ftp', low: 45, high: 55 }
          fixes.push({ path: it.path, message: 'Recovery spin set to 45–55% FTP: heart rate stays high after a rep, so an HR band there is unreachable.' })
        } else if (ctx.sport === 'run' && ctx.settings.thresholdPace) {
          // Zone 1 has no floor (resolve), so walking is fine and only jogging too fast is off target.
          it.s.target = ctx.settings.paceZones?.length
            ? { unit: 'pace_zone', low: 1, high: 2 }
            : { unit: 'pct_threshold_pace', low: 60, high: Math.round(DEFAULT_PACE_ZONES[1]!) }
          fixes.push({ path: it.path, message: 'Recovery jog set to Z1–Z2 pace: heart rate stays high after a rep, so an HR band there is unreachable.' })
        } else {
          it.s.target = null
          fixes.push({ path: it.path, message: 'Dropped the HR target on the recovery: heart rate stays high after a rep, so it is a jog by time or distance.' })
        }
      } else if (level !== 'easy') {
        problems.push({
          path: it.path,
          message: `${Math.round(dur / 60) || 1}-min ${level} step held to heart rate, which lags short efforts: use ${ctx.sport === 'bike' ? 'power (pct_ftp or watts)' : 'pace (pace or pct_threshold_pace)'}.`,
        })
      }
    }
  })
}

type Adjustable = { step: SpecStep; docIndex: number }

/** Spread `diff` seconds over `pool` in proportion to length; each step stays within [cur / f, cur × f]. */
function stretch(pool: Adjustable[], diff: number, factor: number, r: ResolvedWorkout, ctx: CheckContext): boolean {
  const { step } = byPath(r)
  const secs = pool.map((a) => step.get(String(a.docIndex))?.duration ?? 0)
  const sum = secs.reduce((x, y) => x + y, 0)
  if (!(sum > 0)) return false
  pool.forEach((a, i) => {
    const cur = secs[i]!
    const next = Math.min(MAX_SECONDS, cur * factor, Math.max(60, cur / factor, cur + (diff * cur) / sum))
    if (a.step.metres !== null) {
      const unit = METRE_STEP[ctx.sport]
      a.step.metres = Math.max(unit, round(next * (a.step.metres / cur), unit))
    } else {
      a.step.seconds = niceSeconds(next)
    }
  })
  return true
}

/**
 * Fit the total to the session length, in this order: stretch the steady main
 * steps; change the count of the main aerobic repeat (at most ±50 %, only
 * an easy set, never tempo or harder); stretch the
 * warmup/cooldown (at most 2×, so a swim warmup doesn't become 1 km). What's
 * left over is reported as a problem. Only steps of 5 min or more that
 * aren't hard, max-effort, lap-button or rest are stretched.
 */
function fitLength(spec: WorkoutSpec, ctx: CheckContext, fixes: CheckNote[]): void {
  const target = ctx.targetSeconds
  if (!target) return
  const tol = Math.max(180, target * 0.05)
  const before = resolveSpec(spec, ctx).totals.duration
  if (Math.abs(target - before) <= tol) return

  const w = spec.warmup.length
  const stretchable = (a: Adjustable, r: ResolvedWorkout) => {
    const e = byPath(r).step.get(String(a.docIndex))
    return !a.step.max_effort && !a.step.lap_button && !a.step.rest && !!e && e.duration >= 300 && stepLevel(e) !== 'hard'
  }
  const changed: string[] = []
  const off = () => {
    const r = resolveSpec(spec, ctx)
    return { r, diff: target - r.totals.duration }
  }

  let { r, diff } = off()
  const main = spec.main.flatMap((m, i): Adjustable[] => (m.kind === 'step' ? [{ step: m, docIndex: w + i }] : []))
    .filter((a) => stretchable(a, r))
  if (main.length && stretch(main, diff, Infinity, r, ctx)) changed.push('the steady steps')
  ;({ r, diff } = off())

  if (Math.abs(diff) > tol) {
    const { step, top } = byPath(r)
    let best = -1
    let bestSecs = 0
    spec.main.forEach((m, i) => {
      const s = top.get(w + i) ?? 0
      // A quality set's rep count is deliberate and usually named in the title
      // (6×3′ VO2 stays 6×3′, "3×8 min tempo" stays 3×8); only easy aerobic sets change.
      const work = step.get(`${w + i}.0`)
      if (m.kind === 'repeat' && s > bestSecs && work && stepLevel(work) === 'easy') {
        best = i
        bestSecs = s
      }
    })
    const rep = spec.main[best] as Extract<SpecMainItem, { kind: 'repeat' }> | undefined
    if (rep) {
      // At most ±50 %: a bigger change rewrites the session, which is the author's call.
      const lo = Math.max(2, Math.ceil(rep.reps * 0.5))
      const hi = Math.min(MAX_REPS, Math.floor(rep.reps * 1.5))
      const reps = Math.min(hi, Math.max(lo, Math.round(rep.reps + diff / (bestSecs / rep.reps))))
      if (reps !== rep.reps) {
        changed.push(`the reps (${rep.reps} → ${reps})`)
        rep.reps = reps
      }
    }
    ;({ r, diff } = off())
  }

  if (Math.abs(diff) > tol) {
    const ends: Adjustable[] = [
      ...spec.warmup.map((s, i) => ({ step: s, docIndex: i })),
      ...spec.cooldown.map((s, i) => ({ step: s, docIndex: w + spec.main.length + i })),
    ].filter((a) => stretchable(a, r))
    if (ends.length && stretch(ends, diff, 2, r, ctx)) changed.push('the warmup/cooldown')
  }

  const after = resolveSpec(spec, ctx).totals.duration
  if (after !== before && changed.length) {
    fixes.push({ path: 'workout', message: `Adjusted ${changed.join(', ')} to fit ${fmtMin(target)} (was ${fmtMin(before)}).` })
  }
}

export function checkWorkout(input: unknown, ctx: CheckContext): CheckResult {
  const fixes: CheckNote[] = []
  const problems: CheckNote[] = []
  const empty: CheckSummary = { seconds: 0, metres: 0, load: null, hardSeconds: 0, estimated: false }

  const parsed = workoutSpecSchema.safeParse(input)
  if (!parsed.success) {
    return {
      ok: false,
      spec: { warmup: [], main: [], cooldown: [] },
      text: '',
      fixes,
      problems: parsed.error.issues.map((i) => ({ path: i.path.join('.') || 'workout', message: i.message })),
      summary: empty,
    }
  }

  const spec: WorkoutSpec = {
    warmup: parsed.data.warmup.map((s, i) => checkStep(s, `warmup[${i}]`, ctx, fixes, problems)),
    main: parsed.data.main.flatMap((m, i): SpecMainItem[] => {
      const path = `main[${i}]`
      if (m.kind === 'step') return [{ ...checkStep(m, path, ctx, fixes, problems), kind: 'step' }]
      const steps = m.steps.map((s, j) => checkStep(s, `${path}.steps[${j}]`, ctx, fixes, problems))
      const reps = Math.round(m.reps)
      if (!steps.length) {
        problems.push({ path, message: 'Repeat has no steps.' })
        return []
      }
      if (reps === 1) {
        fixes.push({ path, message: 'A 1× repeat is just its steps; flattened.' })
        return steps.map((s) => ({ ...s, kind: 'step' as const }))
      }
      if (reps < 1 || reps > MAX_REPS) problems.push({ path, message: `Repeat count ${m.reps} is outside 2–${MAX_REPS}.` })
      const label = m.label?.replace(/\d+\s*x\b/gi, '').replace(/\s+/g, ' ').trim().slice(0, 40) || null
      return [{ kind: 'repeat', label, reps, steps }]
    }),
    cooldown: parsed.data.cooldown.map((s, i) => checkStep(s, `cooldown[${i}]`, ctx, fixes, problems)),
  }
  if (!spec.main.length) problems.push({ path: 'main', message: 'The workout has no main set.' })
  checkShortHr(spec, ctx, fixes, problems)

  // Work steps need a target to be executable: top-level main steps and the
  // first step of each repeat (the rest are recoveries).
  spec.main.forEach((m, i) => {
    const work = m.kind === 'step' ? [{ s: m as SpecStep, path: `main[${i}]` }] : m.steps.slice(0, 1).map((s) => ({ s, path: `main[${i}].steps[0]` }))
    for (const { s, path } of work) {
      const long = (s.seconds ?? 0) >= 180 || (s.metres ?? 0) >= 200
      if (!s.target && !s.max_effort && !s.rest && (m.kind === 'repeat' || long)) {
        problems.push({ path, message: 'Work step has no target.' })
      }
    }
  })

  // Quality sessions get a warmup and cooldown.
  const levels = (r: ResolvedWorkout) => {
    const w = spec.warmup.length
    const inMain = (e: ResolvedStep) => e.path[0]! >= w && e.path[0]! < w + spec.main.length
    let hard = 0
    let moderate = 0
    for (const e of r.timeline) {
      if (!inMain(e)) continue
      const l = stepLevel(e)
      if (l === 'hard') hard += e.duration
      else if (l === 'moderate') moderate += e.duration
    }
    return { hard, moderate }
  }
  const first = levels(resolveForLevels(spec, ctx))
  if (first.hard > 0) {
    if (!spec.warmup.length) {
      spec.warmup.push(easyStep(ctx, 'warmup'))
      fixes.push({ path: 'warmup', message: 'Added an easy warmup before the hard work.' })
    }
    if (!spec.cooldown.length) {
      spec.cooldown.push(easyStep(ctx, 'cooldown'))
      fixes.push({ path: 'cooldown', message: 'Added an easy cooldown.' })
    }
  }

  fitLength(spec, ctx, fixes)

  const r = resolveSpec(spec, ctx)
  const { hard, moderate } = levels(ctx.measure ? resolveForLevels(spec, ctx) : r)
  if ((ctx.intent === 'easy' || ctx.intent === 'recovery') && hard > 0) {
    problems.push({ path: 'main', message: `Planned as ${ctx.intent} but has ${fmtMin(hard)} at or above threshold.` })
  }
  if (ctx.intent === 'moderate' && hard >= 600) {
    problems.push({ path: 'main', message: `Planned as moderate but has ${fmtMin(hard)} at or above threshold: call it hard or ease the targets.` })
  }
  if (ctx.intent === 'recovery' && moderate > 0) {
    problems.push({ path: 'main', message: `Planned as recovery but has ${fmtMin(moderate)} of tempo.` })
  }
  if (ctx.intent === 'hard' && hard === 0) {
    problems.push({ path: 'main', message: 'Planned as hard but nothing reaches threshold.' })
  }
  if (ctx.targetSeconds) {
    const tol = Math.max(180, ctx.targetSeconds * 0.05)
    if (Math.abs(r.totals.duration - ctx.targetSeconds) > tol) {
      problems.push({
        path: 'workout',
        message: `Workout is ${fmtMin(r.totals.duration)} but the session is ${fmtMin(ctx.targetSeconds)}.`,
      })
    }
  }

  const doc = specToDoc(spec, ctx.sport)
  const lines = doc.steps.reduce((n, s) => n + (s.steps ? s.steps.length + 1 : 1), 0)
  if (lines > MAX_LINES) problems.push({ path: 'workout', message: `${lines} steps is too many for a watch; use repeats.` })

  const text = serializeWorkout(doc, { sport: ctx.sport, zoneCounts: ctx.zoneCounts })
  // Belt and braces: the serializer is corpus-tested, but never hand on text intervals would misread.
  for (const d of parseWorkout(text, { sport: ctx.sport, zoneCounts: ctx.zoneCounts }).diagnostics) {
    if (d.severity !== 'info') problems.push({ path: `text line ${d.line + 1}`, message: d.message })
  }

  return {
    ok: problems.length === 0,
    spec,
    text,
    fixes,
    problems,
    summary: {
      seconds: r.totals.duration,
      metres: Math.round(r.totals.distance),
      load: r.totals.load,
      hardSeconds: hard,
      estimated: r.totals.estimated,
    },
  }
}
