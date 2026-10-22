import type {
  IntensityModel,
  PlannedIntent,
  ReviewSport,
  SessionCategory,
  ZoneShare,
} from './types'

/**
 * Pure classification helpers for the weekly review: what a planned session is
 * (key vs easy, intended intensity), how its minutes split across sports, and
 * how a synced workout's zone times fold into a 3-zone (Seiler) model.
 *
 * Heuristics are deliberately simple and documented — the generator writes
 * `target.rpe` on nearly every session, so RPE drives intent; zone/title text
 * is the fallback.
 */

export type ReviewSessionInput = {
  id: number
  sessionKey: string
  weekNumber: number
  scheduledDate: string
  dayOfWeek: number
  type: string
  title: string
  description?: string | null
  durationMin: number | null
  target?: Record<string, unknown> | null
}

const HARD_TEXT =
  /\b(interval|intervals|threshold|tempo|vo2|max effort|anaerobic|race pace|hill repeats?|hard|sharpener|repeats|sweet ?spot|ss|css|z4|z5|t-pace)\b|\d+\s*[x×]\s*\d+/i
const EASY_TEXT = /\b(z1|z2|easy|recovery|aerobic|endurance|shake ?out|mobility|spin)\b/i
const RACE_TEXT = /(🏁|\brace\b(?!\s*(pace|sim|simulation|-?specific|effort)))/i
const LONG_TEXT = /\blong (run|ride)\b/i

export const LONG_RUN_MIN = 75
export const LONG_BIKE_MIN = 150

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

export function plannedRpe(s: ReviewSessionInput): number | null {
  return num(s.target?.rpe)
}

/** Intended intensity of a planned session. RPE first, then zone/title text. */
export function plannedIntent(s: ReviewSessionInput): PlannedIntent {
  if (s.type === 'rest') return 'easy'
  const rpe = plannedRpe(s)
  if (rpe !== null) {
    if (rpe >= 7) return 'hard'
    if (rpe >= 5) return 'moderate'
    return 'easy'
  }
  const zone = String(s.target?.zone ?? '')
  if (zone && /\b(z4|z5|threshold|vo2|max|race)\b/i.test(zone)) return 'hard'
  if (zone && /\b(z3|tempo|sweet ?spot)\b/i.test(zone)) return 'moderate'
  if (zone && EASY_TEXT.test(zone)) return 'easy'
  if (HARD_TEXT.test(s.title)) return 'hard'
  return 'easy'
}

function looksLikeRace(s: ReviewSessionInput): boolean {
  const zone = String(s.target?.zone ?? '')
  const rpe = plannedRpe(s)
  return /^race\b/i.test(zone) || (RACE_TEXT.test(s.title) && (rpe === null || rpe >= 8))
}

/**
 * Category of a planned session. Key = anything that isn't easy aerobic work
 * or strength: races, tests, substantial bricks, long sessions, and quality
 * (intensity) sessions.
 */
export function sessionCategory(s: ReviewSessionInput): SessionCategory {
  const dur = s.durationMin ?? 0
  const intent = plannedIntent(s)
  if (looksLikeRace(s)) return 'race'
  if (s.type === 'test') return 'test'
  if (s.type === 'strength') return 'strength'
  if (s.type === 'brick') {
    return dur >= 60 || intent !== 'easy' ? 'brick' : 'easy'
  }
  if (s.type === 'run' && (dur >= LONG_RUN_MIN || (LONG_TEXT.test(s.title) && dur >= 60))) {
    return 'long'
  }
  if (s.type === 'bike' && (dur >= LONG_BIKE_MIN || (LONG_TEXT.test(s.title) && dur >= 90))) {
    return 'long'
  }
  if (s.type === 'swim' && dur >= 75 && intent === 'easy') return 'long'
  const rpe = plannedRpe(s)
  if (intent === 'hard') return 'intensity'
  // RPE 6 + explicit quality markers (Z4 reps, "5×2′") is a quality day the
  // generator under-labelled; RPE 5 alone is steady aerobic work.
  if (intent === 'moderate' && rpe !== null && rpe >= 6) {
    const blob = `${s.title} ${String(s.target?.zone ?? '')}`
    if (HARD_TEXT.test(blob)) return 'intensity'
  }
  return 'easy'
}

export function isKeyCategory(c: SessionCategory): boolean {
  return c !== 'easy' && c !== 'strength'
}

/** "Hard day" for stacking purposes — quality work, races, tests, hard bricks.
 *  Long aerobic sessions are not hard for adjacency (Sat long ride → Sun long
 *  run is a normal pattern). */
export function isHardCategory(c: SessionCategory): boolean {
  return c === 'intensity' || c === 'race' || c === 'test' || c === 'brick'
}

export function sportOf(type: string | null | undefined): ReviewSport {
  if (type === 'swim' || type === 'bike' || type === 'run' || type === 'strength') return type
  return 'other'
}

/**
 * Split a planned session's minutes across sports. Bricks are the only
 * multi-sport type: explicit `target.bike/run.duration` wins; a race brick is
 * split like a 70.3 (12/55/33); a brick whose title names only one leg goes to
 * that sport; otherwise 75 % bike / 25 % run.
 */
export function plannedSportMinutes(s: ReviewSessionInput): Partial<Record<ReviewSport, number>> {
  const dur = s.durationMin ?? 0
  if (dur <= 0 || s.type === 'rest') return {}
  if (s.type !== 'brick') {
    const sport = s.type === 'test' ? testSport(s) : sportOf(s.type)
    return { [sport]: dur }
  }
  const t = (s.target ?? {}) as { bike?: { duration?: unknown }; run?: { duration?: unknown } }
  const bike = num(t.bike?.duration)
  const run = num(t.run?.duration)
  if (bike !== null && run !== null) return { bike, run }
  if (looksLikeRace(s)) {
    return { swim: Math.round(dur * 0.12), bike: Math.round(dur * 0.55), run: Math.round(dur * 0.33) }
  }
  const mentionsRun = /\brun\b/i.test(s.title)
  const mentionsBike = /\b(bike|ride|cycl)/i.test(s.title)
  if (mentionsRun && !mentionsBike) return { run: dur }
  if (mentionsBike && !mentionsRun) return { bike: dur }
  return { bike: Math.round(dur * 0.75), run: dur - Math.round(dur * 0.75) }
}

function testSport(s: ReviewSessionInput): ReviewSport {
  const t = s.title.toLowerCase()
  if (/swim|css/.test(t)) return 'swim'
  if (/run|5k|3k|track/.test(t)) return 'run'
  if (/bike|ftp|ride/.test(t)) return 'bike'
  return 'other'
}

/**
 * Planned load estimate (TSS-like). Same IF model as the plan UI's WeekHero so
 * the planned numbers agree with what the athlete sees on the week card.
 */
export function estimatePlannedLoad(s: ReviewSessionInput): number {
  const dur = s.durationMin ?? 0
  if (dur === 0 || s.type === 'rest') return 0
  const rpe = plannedRpe(s)
  let ifx = 0.65
  if (rpe !== null) {
    ifx = Math.max(0.4, Math.min(1.1, rpe / 10 + 0.1))
  } else if (s.target?.zone) {
    const zone = String(s.target.zone).toLowerCase()
    if (/z1|recovery/.test(zone)) ifx = 0.55
    else if (/z2|easy|endurance|aerobic/.test(zone)) ifx = 0.68
    else if (/z3|tempo/.test(zone)) ifx = 0.85
    else if (/z4|threshold|t-pace|css/.test(zone)) ifx = 0.95
    else if (/z5|vo2|hard|max/.test(zone)) ifx = 1.05
  } else if (s.type === 'strength') {
    ifx = 0.55
  }
  return Math.round((dur / 60) * ifx * ifx * 100)
}

/**
 * How a planned session's minutes are *meant* to distribute across the three
 * zones. Session-level intent can't see warm-ups/recoveries, so quality days
 * carry a realistic aerobic share rather than counting 100 % as hard.
 */
export function plannedZoneMinutes(
  s: ReviewSessionInput,
  category: SessionCategory,
): { low: number; mid: number; high: number } {
  const dur = s.durationMin ?? 0
  if (dur <= 0 || s.type === 'rest' || s.type === 'strength') return { low: 0, mid: 0, high: 0 }
  if (category === 'race') return { low: dur * 0.2, mid: dur * 0.5, high: dur * 0.3 }
  const intent = plannedIntent(s)
  if (intent === 'hard') return { low: dur * 0.6, mid: dur * 0.15, high: dur * 0.25 }
  if (intent === 'moderate') {
    if (category === 'intensity') return { low: dur * 0.65, mid: dur * 0.15, high: dur * 0.2 }
    return { low: dur * 0.75, mid: dur * 0.25, high: 0 }
  }
  return { low: dur, mid: 0, high: 0 }
}

/* ────────────────────────────── Zone folding ─────────────────────────── */

export type ZoneWorkout = {
  sport?: string | null
  hrZoneTimesSec?: number[] | null
  powerZoneTimesSec?: Array<{ id: string; secs: number }> | null
  paceZoneTimesSec?: number[] | null
}

export type ZoneSeconds = { low: number; mid: number; high: number; source: 'power' | 'hr' | 'pace' }

function foldIndexed(times: number[], lowEnd: number, midEnd: number) {
  let low = 0
  let mid = 0
  let high = 0
  times.forEach((secs, i) => {
    const v = Number.isFinite(secs) && secs > 0 ? secs : 0
    if (i <= lowEnd) low += v
    else if (i <= midEnd) mid += v
    else high += v
  })
  return { low, mid, high }
}

/**
 * Fold one workout's zone times into low / mid / high seconds.
 *
 * Source preference: power (bike), then HR, then pace. Mapping to Seiler's
 * 3-zone model:
 *   - Power (Coggan 7 + SS overlay): Z1–Z2 low, Z3 mid, Z4+ high. `SS` is an
 *     overlay of Z3/Z4 and is ignored.
 *   - HR, 7 zones (intervals.icu default): Z1–Z2 low, Z3–Z4 mid, Z5+ high.
 *   - HR / pace, ≤6 zones: Z1–Z2 low, Z3 mid, Z4+ high.
 */
export function workoutZoneSeconds(w: ZoneWorkout): ZoneSeconds | null {
  const power = (w.powerZoneTimesSec ?? []).filter((z) => /^Z\d+$/.test(z.id))
  const powerTotal = power.reduce((s, z) => s + (z.secs > 0 ? z.secs : 0), 0)
  if (power.length && powerTotal > 0) {
    let low = 0
    let mid = 0
    let high = 0
    for (const z of power) {
      const n = Number(z.id.slice(1))
      const v = z.secs > 0 ? z.secs : 0
      if (n <= 2) low += v
      else if (n === 3) mid += v
      else high += v
    }
    return { low, mid, high, source: 'power' }
  }
  const hr = w.hrZoneTimesSec ?? []
  const hrTotal = hr.reduce((s, v) => s + (v > 0 ? v : 0), 0)
  if (hr.length && hrTotal > 0) {
    const folded = hr.length >= 7 ? foldIndexed(hr, 1, 3) : foldIndexed(hr, 1, 2)
    return { ...folded, source: 'hr' }
  }
  const pace = w.paceZoneTimesSec ?? []
  const paceTotal = pace.reduce((s, v) => s + (v > 0 ? v : 0), 0)
  if (pace.length && paceTotal > 0) {
    return { ...foldIndexed(pace, 1, 2), source: 'pace' }
  }
  return null
}

export function toShare(low: number, mid: number, high: number): ZoneShare | null {
  const total = low + mid + high
  if (total <= 0) return null
  const lowPct = Math.round((low / total) * 100)
  const highPct = Math.round((high / total) * 100)
  return { lowPct, midPct: 100 - lowPct - highPct, highPct }
}

/**
 * Classify a 3-zone split (Seiler / Treff):
 *   - polarized: ≥ 70 % low and more time high than mid
 *   - pyramidal: ≥ 70 % low and mid ≥ high
 *   - threshold: < 70 % low — too much time in the middle/top for an
 *     endurance block, whatever the shape above it.
 */
export function classifyDistribution(share: ZoneShare | null, minutes: number): IntensityModel {
  if (!share || minutes < 30) return 'unknown'
  if (share.lowPct >= 70) return share.highPct > share.midPct ? 'polarized' : 'pyramidal'
  return 'threshold'
}
