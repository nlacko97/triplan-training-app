import type { CoachAction } from '~~/shared/schemas/coach'
import type { PlanSessionType, SessionTarget } from '~~/shared/schemas/plan'
import type { ReadinessDetail } from '~~/shared/readiness'
import { evaluateActions } from '../coach/policy'
import type { PlanSlice, PlanSliceSession } from '../coach/types'
import type {
  AdjustProposal,
  AdjustSession,
  ProposalKind,
  ProposalMove,
  RationaleItem,
  ReadinessAssessment,
  ReadinessLight,
  ReadinessMetrics,
  SessionIntensity,
  SignalLevel,
} from './types'

/**
 * Rule-based daily readiness adjustment engine. Pure + deterministic: the same
 * input always yields the same status, rationale and proposal (no LLM, no
 * clock, no DB). The loader (load.ts) gathers inputs; the service (service.ts)
 * applies the proposal through the coach apply/revert machinery.
 *
 * Scoring: each signal contributes 0 (ok), 1 (amber) or 2 (red) points.
 *   green  < 2 points (a single mild flag is noted, not acted on)
 *   amber  ≥ 2 points
 *   red    ≥ 5 points, or a red HRV/RHR signal corroborated by another
 *          physiological red/amber (HRV+RHR) or a red TSB
 *
 * Proposal for today's key session:
 *   green                 → no change ("execute as written")
 *   amber + hard session  → swap with the next easy day this week (policy- and
 *                           clustering-safe), else downgrade to Z2 at the same
 *                           duration
 *   amber + long session  → shorten to 70%
 *   amber + easy session  → no change
 *   red                   → rest + 20′ mobility (other sessions today → rest)
 * Every proposal is run through the coach policy engine (phase load caps,
 * same-/adjacent-day hard stacking, within-week moves); a rejected option
 * falls through to the next one.
 */

/* ─────────────────────────── Thresholds ─────────────────────────────────── */

export const RULES = {
  hrv: { redDeltaPct: -15, redZ: -1.5, amberDeltaPct: -7, acuteZ: -1.5 },
  rhr: { redDeltaPct: 8, redZ: 1.5, amberDeltaPct: 4, acuteBpm: 5 },
  sleep: { amberHours: 6, amberScore: 60 },
  tsb: { red: -30, redRatio: -0.4, redAbsolute: -40, amber: -20 },
  ramp: { amberPerWeek: 8 },
  rpe: { yesterdayAmber: 8, avgAmber: 7, avgMinDays: 2 },
  checkin: { soreness: 8, motivation: 3, sleep: 3, maxAgeDays: 7 },
  status: { amberPoints: 2, redPoints: 5 },
  /** Wellness older than this many days is ignored for HRV/RHR scoring. */
  staleIgnoreDays: 2,
  shortenFactor: 0.7,
  redMobilityMin: 20,
} as const

const LONG_MIN: Record<PlanSessionType, number> = {
  run: 90,
  bike: 150,
  brick: 120,
  swim: 75,
  strength: 9999,
  rest: 9999,
  test: 9999,
}

/* ─────────────────────────── Inputs ─────────────────────────────────────── */

export type RpeEntry = {
  date: string
  rpe: number
  label: string | null
  source: 'activity' | 'log'
}

export type EngineInput = {
  todayIso: string
  readiness: ReadinessDetail | null
  fitness: {
    ctl: number | null
    atl: number | null
    tsb: number | null
    /** CTL 7 days before today (for the weekly ramp). */
    ctl7dAgo: number | null
  } | null
  /** Session RPE (1–10) from synced activities and manual logs, any dates —
   *  the engine only looks at the 3 days before today. */
  rpe: RpeEntry[]
  /** Latest weekly check-in (1–10 scales; soreness 10 = wrecked). */
  checkin: {
    date: string
    sleep: number | null
    soreness: number | null
    motivation: number | null
  } | null
  slice: PlanSlice | null
  /** Plan sessions already logged/matched today — never adjusted. */
  doneSessionIds?: number[]
}

/* ─────────────────────────── Entry point ────────────────────────────────── */

export function assessReadiness(input: EngineInput): ReadinessAssessment {
  const { items, metrics, stale } = assessSignals(input)
  const points = items.reduce((s, i) => s + i.points, 0)
  const status = classify(items, points)

  const done = new Set(input.doneSessionIds ?? [])
  const todaySessions = sessionsOn(input.slice, input.todayIso).map((s) =>
    toAdjustSession(s, done.has(s.id)),
  )
  const proposal = buildProposal(status, todaySessions, input)

  return {
    date: input.todayIso,
    status,
    points,
    rationale: items,
    whyLine: buildWhyLine(items, status),
    stale,
    metrics,
    todaySessions,
    proposal,
  }
}

/* ─────────────────────────── Signals ────────────────────────────────────── */

function assessSignals(input: EngineInput): {
  items: RationaleItem[]
  metrics: ReadinessMetrics
  stale: ReadinessAssessment['stale']
} {
  const items: RationaleItem[] = []
  const r = input.readiness
  const hasWellness = Boolean(r && r.asOfDate)
  const daysStale = r?.daysStale ?? 0
  const wellnessIgnored = hasWellness && daysStale >= RULES.staleIgnoreDays
  const metrics: ReadinessMetrics = {
    hrvDeltaPct: null,
    hrv7d: null,
    hrvBaseline: null,
    rhrDeltaPct: null,
    rhr7d: null,
    rhrBaseline: null,
    sleepHours: null,
    sleepScore: null,
    ctl: null,
    atl: null,
    tsb: null,
    ramp7d: null,
    rpeYesterday: null,
    rpe3dAvg: null,
  }

  /* ── data freshness ── */
  if (!hasWellness) {
    items.push(info('data', 'No wellness data synced — HRV, resting HR and sleep not scored.', null))
  } else if (wellnessIgnored) {
    items.push(
      info(
        'data',
        `Latest wellness is ${daysStale} days old (${r!.asOfDate}) — HRV, resting HR and sleep not scored.`,
        null,
      ),
    )
  } else if (daysStale > 0) {
    items.push(
      info('data', `Today's wellness hasn't synced — using ${r!.asOfDate}. Last night's sleep not scored.`, null),
    )
  }

  /* ── HRV ── */
  if (r && hasWellness && !wellnessIgnored) {
    const h = r.components.hrv
    metrics.hrv7d = round(h.rollingMean, 0)
    metrics.hrvBaseline = round(h.baselineMean, 0)
    metrics.hrvDeltaPct = round(h.deltaPct, 0)
    if (h.baselineMean === null || h.rollingMean === null || h.deltaPct === null) {
      if (h.rollingMean !== null || h.latest !== null) {
        items.push(
          info(
            'hrv',
            `HRV baseline still building (${h.baselinePoints}/7 readings) — not scored.`,
            null,
          ),
        )
      }
    } else {
      const d = h.deltaPct
      const z = h.rollingZ ?? 0
      const base = `HRV 7-day avg ${fmt(h.rollingMean, 0)} ms is ${fmtPct(d)} vs your 60-day baseline (${fmt(h.baselineMean, 0)} ms)`
      const short = `HRV ${fmtPct(d)} vs 60-day baseline`
      if (d <= RULES.hrv.redDeltaPct || z <= RULES.hrv.redZ) {
        items.push(sig('hrv', 'red', 2, `${base} — well below your normal range.`, short))
      } else if (h.status === 'below' || d <= RULES.hrv.amberDeltaPct) {
        items.push(sig('hrv', 'amber', 1, `${base} — below your normal range.`, short))
      } else if (h.latestZ !== null && h.latestZ <= RULES.hrv.acuteZ && h.latest !== null) {
        items.push(
          sig(
            'hrv',
            'amber',
            1,
            `Last reading ${fmt(h.latest, 0)} ms is a sharp single-night drop (trend ${fmtPct(d)}).`,
            `HRV ${fmt(h.latest, 0)} ms last night`,
          ),
        )
      } else {
        items.push(sig('hrv', 'ok', 0, `${base} — within normal range.`, short))
      }
    }

    /* ── Resting HR ── */
    const hr = r.components.restingHr
    metrics.rhr7d = round(hr.rollingMean, 0)
    metrics.rhrBaseline = round(hr.baselineMean, 0)
    metrics.rhrDeltaPct = round(hr.deltaPct, 0)
    if (hr.baselineMean !== null && hr.rollingMean !== null && hr.deltaPct !== null) {
      const d = hr.deltaPct
      const z = hr.rollingZ ?? 0
      const base = `Resting HR 7-day avg ${fmt(hr.rollingMean, 0)} bpm is ${fmtPct(d)} vs baseline (${fmt(hr.baselineMean, 0)} bpm)`
      const short = `RHR ${fmtPct(d)} vs baseline`
      const acute =
        hr.latest !== null && hr.latest - hr.baselineMean >= RULES.rhr.acuteBpm
      if (d >= RULES.rhr.redDeltaPct || z >= RULES.rhr.redZ) {
        items.push(sig('rhr', 'red', 2, `${base} — elevated.`, short))
      } else if (hr.status === 'above' || d >= RULES.rhr.amberDeltaPct) {
        items.push(sig('rhr', 'amber', 1, `${base} — above normal.`, short))
      } else if (acute) {
        items.push(
          sig(
            'rhr',
            'amber',
            1,
            `Resting HR ${fmt(hr.latest, 0)} bpm this morning is ${fmt(hr.latest! - hr.baselineMean, 0)} bpm above baseline.`,
            `RHR +${fmt(hr.latest! - hr.baselineMean, 0)} bpm today`,
          ),
        )
      } else {
        items.push(sig('rhr', 'ok', 0, `${base} — normal.`, null))
      }
    }

    /* ── Sleep (last night only — skipped when today's entry is missing) ── */
    if (daysStale === 0) {
      const s = r.components.sleep
      const hours = s.sleepDurationSec !== null ? s.sleepDurationSec / 3600 : null
      metrics.sleepHours = round(hours, 1)
      metrics.sleepScore = round(s.sleepScore, 0)
      const shortSleep = hours !== null && hours < RULES.sleep.amberHours
      const lowScore = s.sleepScore !== null && s.sleepScore < RULES.sleep.amberScore
      const parts: string[] = []
      if (hours !== null) parts.push(`${fmt(hours, 1)} h`)
      if (s.sleepScore !== null) parts.push(`score ${fmt(s.sleepScore, 0)}`)
      if (parts.length) {
        if (shortSleep || lowScore) {
          items.push(
            sig(
              'sleep',
              'amber',
              1,
              `Sleep last night: ${parts.join(', ')} — short of what recovery needs.`,
              hours !== null ? `${fmt(hours, 1)} h sleep` : `sleep score ${fmt(s.sleepScore, 0)}`,
            ),
          )
        } else {
          items.push(sig('sleep', 'ok', 0, `Sleep last night: ${parts.join(', ')}.`, null))
        }
      }
    }
  }

  /* ── TSB / ramp ── */
  const f = input.fitness
  if (f && f.tsb !== null) {
    metrics.ctl = round(f.ctl, 0)
    metrics.atl = round(f.atl, 0)
    metrics.tsb = round(f.tsb, 0)
    const tsb = f.tsb
    const ratio = f.ctl && f.ctl > 0 ? tsb / f.ctl : null
    const base = `TSB ${fmtSigned(tsb, 0)} (CTL ${fmt(f.ctl, 0)}, ATL ${fmt(f.atl, 0)})`
    const short = `TSB ${fmtSigned(tsb, 0)}`
    if (
      tsb <= RULES.tsb.redAbsolute ||
      (tsb <= RULES.tsb.red && ratio !== null && ratio <= RULES.tsb.redRatio)
    ) {
      items.push(sig('tsb', 'red', 2, `${base} — deep accumulated fatigue.`, short))
    } else if (tsb <= RULES.tsb.amber) {
      items.push(sig('tsb', 'amber', 1, `${base} — carrying significant fatigue.`, short))
    } else {
      items.push(sig('tsb', 'ok', 0, `${base}.`, short))
    }
    if (f.ctl !== null && f.ctl7dAgo !== null) {
      const ramp = f.ctl - f.ctl7dAgo
      metrics.ramp7d = round(ramp, 1)
      if (ramp > RULES.ramp.amberPerWeek) {
        items.push(
          sig(
            'ramp',
            'amber',
            1,
            `CTL ramp ${fmtSigned(ramp, 1)} over 7 days — faster than ~${RULES.ramp.amberPerWeek}/week is hard to absorb.`,
            `ramp ${fmtSigned(ramp, 1)}/wk`,
          ),
        )
      }
    }
  }

  /* ── Session RPE, last 3 days ── */
  const yesterday = addDaysIso(input.todayIso, -1)
  const from = addDaysIso(input.todayIso, -3)
  const window = input.rpe.filter(
    (e) => e.date >= from && e.date <= yesterday && e.rpe >= 1 && e.rpe <= 10,
  )
  if (window.length) {
    const byDay = new Map<string, RpeEntry>()
    for (const e of window) {
      const prev = byDay.get(e.date)
      if (!prev || e.rpe > prev.rpe) byDay.set(e.date, e)
    }
    const days = [...byDay.values()]
    const avg = days.reduce((s, e) => s + e.rpe, 0) / days.length
    const y = byDay.get(yesterday) ?? null
    metrics.rpeYesterday = y ? y.rpe : null
    metrics.rpe3dAvg = round(avg, 1)
    const yHigh = y !== null && y.rpe >= RULES.rpe.yesterdayAmber
    const avgHigh = days.length >= RULES.rpe.avgMinDays && avg >= RULES.rpe.avgAmber
    if (yHigh) {
      const lbl = y!.label ? ` (${y!.label})` : ''
      items.push(
        sig(
          'rpe',
          'amber',
          1,
          `RPE ${fmt(y!.rpe, 0)} yesterday${lbl}${avgHigh ? `; ${days.length}-day avg ${fmt(avg, 1)}` : ''}.`,
          `RPE ${fmt(y!.rpe, 0)} yesterday`,
        ),
      )
    } else if (avgHigh) {
      items.push(
        sig(
          'rpe',
          'amber',
          1,
          `Session RPE averaged ${fmt(avg, 1)} over the last ${days.length} training days.`,
          `RPE avg ${fmt(avg, 1)} (3d)`,
        ),
      )
    } else {
      items.push(
        sig(
          'rpe',
          'ok',
          0,
          y
            ? `RPE ${fmt(y.rpe, 0)} yesterday; ${days.length}-day avg ${fmt(avg, 1)}.`
            : `Session RPE ${days.length}-day avg ${fmt(avg, 1)}.`,
          null,
        ),
      )
    }
  }

  /* ── Weekly check-in (≤ 7 days old; capped at 1 point) ── */
  const c = input.checkin
  if (c && daysBetween(c.date, input.todayIso) <= RULES.checkin.maxAgeDays) {
    const flags: string[] = []
    if (c.soreness !== null && c.soreness >= RULES.checkin.soreness) flags.push(`soreness ${c.soreness}/10`)
    if (c.motivation !== null && c.motivation <= RULES.checkin.motivation)
      flags.push(`motivation ${c.motivation}/10`)
    if (c.sleep !== null && c.sleep <= RULES.checkin.sleep) flags.push(`sleep quality ${c.sleep}/10`)
    if (flags.length) {
      items.push(sig('checkin', 'amber', 1, `Weekly check-in (${c.date}): ${flags.join(', ')}.`, flags[0]!))
    }
  }

  return {
    items,
    metrics,
    stale: {
      hasWellness,
      isStale: hasWellness ? daysStale > 0 : true,
      asOfDate: r?.asOfDate ?? null,
      daysStale,
      wellnessIgnored,
    },
  }
}

function classify(items: RationaleItem[], points: number): ReadinessLight {
  const lvl = (k: RationaleItem['key']) => items.find((i) => i.key === k)?.level ?? 'ok'
  const hrv = lvl('hrv')
  const rhr = lvl('rhr')
  const tsb = lvl('tsb')
  const physioRed = hrv === 'red' || rhr === 'red'
  const corroborated =
    (hrv === 'red' && (rhr === 'red' || rhr === 'amber')) ||
    (rhr === 'red' && hrv === 'amber') ||
    (physioRed && tsb === 'red')
  if (points >= RULES.status.redPoints || corroborated) return 'red'
  if (points >= RULES.status.amberPoints) return 'amber'
  return 'green'
}

function buildWhyLine(items: RationaleItem[], status: ReadinessLight): string {
  const rank: Record<SignalLevel, number> = { red: 0, amber: 1, ok: 2, info: 3 }
  const order: RationaleItem['key'][] = ['hrv', 'rhr', 'tsb', 'rpe', 'sleep', 'ramp', 'checkin']
  const withShort = items.filter((i) => i.short)
  const flagged = withShort.filter((i) => i.level === 'red' || i.level === 'amber')
  const pool = status === 'green' || flagged.length === 0 ? withShort : flagged
  return [...pool]
    .sort((a, b) => rank[a.level] - rank[b.level] || order.indexOf(a.key) - order.indexOf(b.key))
    .slice(0, 3)
    .map((i) => i.short)
    .join(' · ')
}

/* ─────────────────────────── Session classification ─────────────────────── */

const HARD_TEXT =
  /\b(vo2(?:\s?max)?|threshold|intervals?|tempo|sweet[\s-]?spot|race[\s-]?pace|hill\s+repeats?|anaerobic|max(?:imal)?\s+effort|hard|css|fartlek|lactate|over[\s-]?unders?|cruise|time[\s-]trial)\b/i
const HARD_ZONE = /\bz(?:one)?\s?[4-7]\b/i
const LONG_TEXT = /\blong\b/i

export function classifyIntensity(s: {
  type: PlanSessionType
  title: string
  durationMin: number | null
  target: SessionTarget | null | undefined
}): { intensity: SessionIntensity; isLong: boolean } {
  const t = s.target ?? {}
  const dur = s.durationMin ?? 0
  const isLong =
    dur >= LONG_MIN[s.type] || (LONG_TEXT.test(s.title) && dur >= 60 && s.type !== 'strength')
  if (s.type === 'rest') return { intensity: 'rest', isLong: false }
  if (s.type === 'test') return { intensity: 'hard', isLong }
  if (s.type === 'strength') return { intensity: 'moderate', isLong: false }

  const text = [s.title, t.zone ?? '', t.intervals ?? ''].join(' ')
  let hard = HARD_TEXT.test(text) || HARD_ZONE.test(t.zone ?? '')
  if (!hard && typeof t.rpe === 'number' && t.rpe >= 7) hard = true
  if (!hard && hasHardPowerPct(t.power)) hard = true
  if (!hard && hardStructureMinutes(t) >= 6) hard = true
  return { intensity: hard ? 'hard' : 'easy', isLong }
}

/** "95-105% FTP" → hard when any % ≥ 88. */
function hasHardPowerPct(power: string | undefined): boolean {
  if (!power) return false
  const m = power.match(/(\d{2,3})\s*(?:-\s*(\d{2,3}))?\s*%/g)
  if (!m) return false
  return m.some((frag) => {
    const nums = frag.match(/\d{2,3}/g)?.map(Number) ?? []
    return nums.some((n) => n >= 88 && n <= 200)
  })
}

/** Minutes spent in Z4+ / RPE ≥ 7 work inside main/set blocks. Short strides
 *  inside an easy run stay under the 6-minute bar. */
function hardStructureMinutes(t: SessionTarget): number {
  const blocks = t.structure?.blocks ?? []
  let total = 0
  const isHardTarget = (bt: { zone?: string; rpe?: number } | undefined) =>
    Boolean(bt && (HARD_ZONE.test(bt.zone ?? '') || (typeof bt.rpe === 'number' && bt.rpe >= 7)))
  for (const b of blocks) {
    if (b.kind !== 'main' && b.kind !== 'set') continue
    if (b.reps) {
      const stepMin = b.reps.steps
        .filter((st) => isHardTarget(st.target))
        .reduce((sum, st) => sum + st.durationMin, 0)
      total += stepMin * b.reps.count
    } else if (isHardTarget(b.target)) {
      total += b.durationMin
    }
  }
  return total
}

function toAdjustSession(s: PlanSliceSession, done = false): AdjustSession {
  const c = classifyIntensity(s)
  return {
    id: s.id,
    sessionKey: s.sessionKey,
    weekNumber: s.weekNumber,
    scheduledDate: s.scheduledDate,
    type: s.type,
    title: s.title,
    description: s.description,
    durationMin: s.durationMin,
    target: s.target,
    source: s.source,
    intensity: c.intensity,
    isLong: c.isLong,
    done,
  }
}

function sessionsOn(slice: PlanSlice | null, date: string): PlanSliceSession[] {
  if (!slice) return []
  const out: PlanSliceSession[] = []
  for (const w of slice.weeks) for (const s of w.sessions) if (s.scheduledDate === date) out.push(s)
  return out.sort((a, b) => a.sessionKey.localeCompare(b.sessionKey) || a.id - b.id)
}

/* ─────────────────────────── Proposals ──────────────────────────────────── */

const INTENSITY_RANK: Record<SessionIntensity, number> = { hard: 3, moderate: 2, easy: 1, rest: 0 }

/** The session the day is built around: hardest, then longest, then first. */
export function pickKeySession(sessions: AdjustSession[]): AdjustSession | null {
  const pool = sessions.filter((s) => s.type !== 'rest' && !s.done)
  if (!pool.length) return null
  return [...pool].sort(
    (a, b) =>
      INTENSITY_RANK[b.intensity] - INTENSITY_RANK[a.intensity] ||
      Number(b.isLong) - Number(a.isLong) ||
      (b.durationMin ?? 0) - (a.durationMin ?? 0) ||
      a.id - b.id,
  )[0]!
}

type Candidate = {
  kind: ProposalKind
  headline: string
  summary: string
  actions: CoachAction[]
  moves: ProposalMove[]
  adjustedToday: AdjustSession[]
}

function buildProposal(
  status: ReadinessLight,
  today: AdjustSession[],
  input: EngineInput,
): AdjustProposal {
  const key = pickKeySession(today)
  const active = today.filter((s) => s.type !== 'rest' && !s.done)

  const none = (headline: string, summary: string): AdjustProposal =>
    finalize(input.todayIso, key, {
      kind: 'none',
      headline,
      summary,
      actions: [],
      moves: [],
      adjustedToday: today,
    })

  if (!input.slice) return none('No plan', 'No active plan — nothing to adjust.')
  if (!today.some((s) => s.type !== 'rest'))
    return none('Rest day', 'Nothing scheduled today — recover well.')
  if (!key) return none('Already done', "Today's sessions are already logged.")

  if (status === 'green') {
    return none(
      'Execute as written',
      key.intensity === 'hard'
        ? `Recovery markers support it — hit "${key.title}" as planned.`
        : 'Recovery markers are fine — train as planned.',
    )
  }

  const candidates: Candidate[] = []
  if (status === 'red') {
    candidates.push(restCandidate(active, key, today))
  } else if (key.intensity === 'hard') {
    const hardToday = active.filter((s) => s.intensity === 'hard')
    if (hardToday.length === 1) {
      const swap = swapCandidate(key, today, input)
      if (swap) candidates.push(swap)
    }
    candidates.push(downgradeCandidate(hardToday, today))
  } else if (key.isLong) {
    candidates.push(shortenCandidate(key, today))
  } else {
    return none(
      'Keep it easy',
      `Amber, but "${key.title}" is already easy — no change. Keep it genuinely conversational.`,
    )
  }

  for (const c of candidates) {
    const evaluation = evaluateActions(c.actions, input.slice)
    if (!evaluation.summary.hasRejections) {
      return finalize(input.todayIso, key, c, {
        approved: true,
        warnings: evaluation.actionResults.flatMap((r) => r.warnings),
        violations: [],
      })
    }
  }
  const last = candidates[candidates.length - 1]
  const evaluation = last ? evaluateActions(last.actions, input.slice) : null
  return finalize(
    input.todayIso,
    key,
    {
      kind: 'none',
      headline: 'No safe change',
      summary: 'The adjustment would break plan rules — train by feel and keep intensity in check.',
      actions: [],
      moves: [],
      adjustedToday: today,
    },
    {
      approved: false,
      warnings: [],
      violations: evaluation?.actionResults.flatMap((r) => r.violations) ?? [],
    },
  )
}

function finalize(
  todayIso: string,
  key: AdjustSession | null,
  c: Candidate,
  policy: AdjustProposal['policy'] = { approved: true, warnings: [], violations: [] },
): AdjustProposal {
  return {
    id: proposalId(todayIso, c.kind, c.actions),
    kind: c.kind,
    headline: c.headline,
    summary: c.summary,
    keySessionId: key?.id ?? null,
    actions: c.actions,
    adjustedToday: c.adjustedToday,
    moves: c.moves,
    policy,
  }
}

/* ── red: rest + mobility ── */

function restCandidate(active: AdjustSession[], key: AdjustSession, today: AdjustSession[]): Candidate {
  const mobility = {
    type: 'rest' as const,
    title: 'Rest + mobility',
    description:
      'Readiness is red — today is for recovery. 20 minutes of easy mobility or a walk, hydrate, and get to bed early.',
    durationMin: RULES.redMobilityMin,
    target: {
      zone: 'Z1',
      rpe: 1,
      notes: 'Readiness-adjusted (red).',
      structure: {
        blocks: [
          {
            kind: 'main' as const,
            label: 'Mobility / easy stretching',
            durationMin: RULES.redMobilityMin,
            target: { zone: 'Z1', rpe: 1 },
          },
        ],
      },
    },
  }
  const off = {
    type: 'rest' as const,
    title: 'Rest',
    description: 'Dropped for recovery (readiness red).',
    durationMin: 0,
    target: { notes: 'Readiness-adjusted (red).' },
  }
  const actions: CoachAction[] = active.map((s) => ({
    type: 'update_session',
    sessionId: s.id,
    changes: s.id === key.id ? mobility : off,
    reason: 'Readiness red: recovery markers call for rest today.',
  }))
  const adjustedToday = today.map((s) => {
    if (!active.some((a) => a.id === s.id)) return s
    const ch = s.id === key.id ? mobility : off
    return { ...s, ...ch, target: ch.target as SessionTarget, intensity: 'rest' as const, isLong: false }
  })
  return {
    kind: 'rest',
    headline: 'Rest + 20′ mobility',
    summary:
      active.length > 1
        ? `Replace today's ${active.length} sessions with rest and 20′ of mobility.`
        : `Replace "${key.title}" with rest and 20′ of mobility.`,
    actions,
    moves: [],
    adjustedToday,
  }
}

/* ── amber + hard: downgrade to Z2, same duration ── */

const Z2_TITLE: Record<PlanSessionType, string> = {
  run: 'Easy aerobic run · Z2',
  bike: 'Aerobic ride · Z2',
  swim: 'Aerobic swim · Z2',
  brick: 'Aerobic brick · Z2',
  strength: 'Light strength',
  rest: 'Rest',
  test: 'Aerobic session · Z2 (test postponed)',
}

export function z2Target(durationMin: number): SessionTarget {
  const total = Math.max(0, Math.round(durationMin))
  const notes = 'Readiness-adjusted: steady Z2, conversational, no surges.'
  if (total < 20) {
    return {
      zone: 'Z2',
      rpe: 3,
      notes,
      structure: { blocks: [{ kind: 'main', label: 'Steady Z2', durationMin: total, target: { zone: 'Z2', rpe: 3 } }] },
    }
  }
  const wu = Math.min(10, Math.round(total * 0.15))
  const cd = Math.min(10, Math.max(5, Math.round(total * 0.1)))
  return {
    zone: 'Z2',
    rpe: 3,
    notes,
    structure: {
      blocks: [
        { kind: 'warmup', label: 'Easy build', durationMin: wu, target: { zone: 'Z1', rpe: 2 } },
        { kind: 'main', label: 'Steady Z2', durationMin: total - wu - cd, target: { zone: 'Z2', rpe: 3 } },
        { kind: 'cooldown', label: 'Easy', durationMin: cd, target: { zone: 'Z1', rpe: 2 } },
      ],
    },
  }
}

function downgradeCandidate(hard: AdjustSession[], today: AdjustSession[]): Candidate {
  const changesFor = (s: AdjustSession) => {
    const dur = s.durationMin ?? 0
    return {
      title: Z2_TITLE[s.type],
      description: `Readiness amber — the planned quality work becomes an easy Z2 effort at the same ${dur}′. Keep it conversational and save the quality for when markers recover.`,
      durationMin: dur,
      target: z2Target(dur),
    }
  }
  const actions: CoachAction[] = hard.map((s) => ({
    type: 'update_session',
    sessionId: s.id,
    changes: changesFor(s),
    reason: 'Readiness amber: swap intensity for aerobic volume today.',
  }))
  const ids = new Set(hard.map((s) => s.id))
  const adjustedToday = today.map((s) =>
    ids.has(s.id) ? { ...s, ...changesFor(s), intensity: 'easy' as const } : s,
  )
  const first = hard[0]!
  return {
    kind: 'downgrade',
    headline: `Z2, same ${fmtDur(first.durationMin)}`,
    summary:
      hard.length > 1
        ? `Turn today's ${hard.length} quality sessions into steady Z2 at the same duration.`
        : `Turn "${first.title}" into steady Z2 at the same ${fmtDur(first.durationMin)}.`,
    actions,
    moves: [],
    adjustedToday,
  }
}

/* ── amber + long: shorten to 70% ── */

function shortenCandidate(key: AdjustSession, today: AdjustSession[]): Candidate {
  const orig = key.durationMin ?? 0
  const dur = Math.max(5, Math.round((orig * RULES.shortenFactor) / 5) * 5)
  const zone = key.target?.zone && !HARD_ZONE.test(key.target.zone) ? key.target.zone : 'Z2'
  const base = z2Target(dur)
  const target: SessionTarget = {
    ...key.target,
    zone,
    notes: `Readiness-adjusted: shortened from ${orig}′ to ${dur}′.`,
    structure: retargetStructure(base, zone),
  }
  // Brick legs (target.bike/run durations) would re-inflate durationMin in apply.
  delete (target as Record<string, unknown>).bike
  delete (target as Record<string, unknown>).run
  const title = key.title.length <= 108 ? `${key.title} (shortened)` : key.title
  const changes = {
    title,
    description: `Readiness amber — same easy intent, ${dur}′ instead of ${orig}′ (70%). Stop early if it feels heavy.`,
    durationMin: dur,
    target,
  }
  return {
    kind: 'shorten',
    headline: `Shorten to ${fmtDur(dur)}`,
    summary: `Cut "${key.title}" from ${fmtDur(orig)} to ${fmtDur(dur)} (70%).`,
    actions: [
      {
        type: 'update_session',
        sessionId: key.id,
        changes,
        reason: 'Readiness amber: trim the long session to protect recovery.',
      },
    ],
    moves: [],
    adjustedToday: today.map((s) => (s.id === key.id ? { ...s, ...changes } : s)),
  }
}

function retargetStructure(base: SessionTarget, zone: string): SessionTarget['structure'] {
  const blocks = base.structure?.blocks ?? []
  return {
    blocks: blocks.map((b) => (b.kind === 'main' ? { ...b, label: `Steady ${zone}`, target: { ...b.target, zone } } : b)),
  }
}

/* ── amber + hard: swap with the next easy day this week ── */

function swapCandidate(
  key: AdjustSession,
  today: AdjustSession[],
  input: EngineInput,
): Candidate | null {
  const slice = input.slice
  if (!slice) return null
  if (slice.raceWeeks.has(key.weekNumber)) return null
  const week = slice.weeks.find((w) => w.weekNumber === key.weekNumber)
  if (!week) return null
  const weekEnd = addDaysIso(week.weekStartDate, 6)

  const all = slice.weeks.flatMap((w) => w.sessions)
  const classified = new Map(all.map((s) => [s.id, classifyIntensity(s)]))
  const hardDates = new Set(
    all
      .filter((s) => s.id !== key.id && classified.get(s.id)!.intensity === 'hard')
      .map((s) => s.scheduledDate),
  )

  const candidatesFor = (minGap: number) => {
    for (let d = addDaysIso(input.todayIso, minGap); d <= weekEnd; d = addDaysIso(d, 1)) {
      const day = all.filter((s) => s.scheduledDate === d && s.type !== 'rest')
      if (!day.length) continue
      const allEasy = day.every((s) => {
        const c = classified.get(s.id)!
        return c.intensity === 'easy' && !c.isLong
      })
      if (!allEasy) continue
      // No new hard-day clustering around the destination.
      if (hardDates.has(addDaysIso(d, -1)) || hardDates.has(addDaysIso(d, 1))) continue
      return { date: d, sessions: day }
    }
    return null
  }
  // Prefer ≥ 2 days out (markers rarely recover overnight), then tomorrow.
  const hit = candidatesFor(2) ?? candidatesFor(1)
  if (!hit) return null

  const actions: CoachAction[] = [
    {
      type: 'move_session',
      sessionId: key.id,
      newDate: hit.date,
      reason: 'Readiness amber: push the quality session to a fresher day.',
    },
    ...hit.sessions.map(
      (s): CoachAction => ({
        type: 'move_session',
        sessionId: s.id,
        newDate: input.todayIso,
        reason: 'Readiness amber: bring the easy session forward.',
      }),
    ),
  ]
  const moves: ProposalMove[] = [
    { sessionId: key.id, title: key.title, fromDate: input.todayIso, toDate: hit.date },
    ...hit.sessions.map((s) => ({
      sessionId: s.id,
      title: s.title,
      fromDate: s.scheduledDate,
      toDate: input.todayIso,
    })),
  ]
  const movedIn = hit.sessions.map((s) => ({
    ...toAdjustSession(s),
    scheduledDate: input.todayIso,
  }))
  const dayName = weekdayName(hit.date)
  const easyTitle = hit.sessions.length === 1 ? `"${hit.sessions[0]!.title}"` : `${dayName}'s easy sessions`
  return {
    kind: 'swap',
    headline: `Swap with ${dayName}`,
    summary: `Do ${easyTitle} today and move "${key.title}" to ${dayName} (${hit.date}).`,
    actions,
    moves,
    adjustedToday: [...today.filter((s) => s.id !== key.id), ...movedIn],
  }
}

/* ─────────────────────────── Helpers ────────────────────────────────────── */

function sig(
  key: RationaleItem['key'],
  level: SignalLevel,
  points: number,
  text: string,
  short: string | null,
): RationaleItem {
  return { key, level, points, text, short }
}

function info(key: RationaleItem['key'], text: string, short: string | null): RationaleItem {
  return { key, level: 'info', points: 0, text, short }
}

function round(n: number | null | undefined, dp: number): number | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null
  const f = 10 ** dp
  return Math.round(n * f) / f
}

function fmt(n: number | null | undefined, dp: number): string {
  const r = round(n, dp)
  return r === null ? '—' : r.toFixed(dp)
}

/** Signed with a real minus sign: "−14", "+3", "0". */
function fmtSigned(n: number, dp: number): string {
  const r = round(n, dp) ?? 0
  if (r === 0) return (0).toFixed(dp)
  return `${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(dp)}`
}

function fmtPct(n: number): string {
  return `${fmtSigned(n, 0)}%`
}

function fmtDur(min: number | null): string {
  const m = min ?? 0
  if (m >= 60) {
    const h = Math.floor(m / 60)
    const r = m % 60
    return r === 0 ? `${h}h` : `${h}h${String(r).padStart(2, '0')}`
  }
  return `${m}′`
}

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000,
  )
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
function weekdayName(iso: string): string {
  return WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]!
}

/** FNV-1a over the canonical proposal — stable across processes. */
export function proposalId(date: string, kind: ProposalKind, actions: CoachAction[]): string {
  const str = JSON.stringify({ date, kind, actions })
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `${date}-${(h >>> 0).toString(16).padStart(8, '0')}`
}
