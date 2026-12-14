import OpenAI from 'openai'
import { eq, and } from 'drizzle-orm'
import { z } from 'zod'
import { useDb, schema } from '../../db/client'
import { isReasoningModel, useOpenAi } from './openai'
import { assertAiAvailable } from '../consent/garminAi'
import { buildContext, type GenerationContext } from './context'
import { addDays, isoDate, parseISO } from './date'
import {
  buildOutlineSkeleton,
  pickDiagnosticWeek,
  renderPlanSummary,
  shouldRampVolume,
  type OutlineSkeletonWeek,
  type WeekRaceContext,
} from './skeleton'
import { buildDiagnosticTests, detectMissingMetrics } from './tests'
import { summarizeRecentReviews } from '../review/service'
import { buildTrainingHistory, type TrainingHistorySummary } from './history'
import { logAiUsage, type AiUsageInfo } from '../../utils/log-ai-usage'
import type { AthleteMetricsInput } from '~~/shared/schemas/metrics'
import type { AthleteProfileInput } from '~~/shared/schemas/profile'
import {
  planGenerationInputSchema,
  planSessionsBatchSchema,
  type PlanGenerationInput,
  type PlanPhase,
  type PlanSessionAi,
  type PlanSessionType,
  type SessionBlock,
  PHASE_LABELS,
} from '~~/shared/schemas/plan'

type UsageCallback = (model: string, usage: AiUsageInfo) => void

// Single LLM pass — the sessions model handles session content. The outline (phase +
// hoursTarget + recovery placement + per-week race context) used to be a
// separate gpt-5 call but is now derived deterministically in `./skeleton`,
// which removes a whole class of periodisation bugs (build straight after a
// race, stale "upcoming X" focus text, deload placed wrong) and saves one
// OpenAI round-trip per plan.
// gpt-5-mini was retired by OpenAI (404 "deprecated") in Dec 2026; gpt-6-luna is
// the cheapest current model and the one the coach already uses.
const SESSIONS_MODEL = process.env.PLAN_MODEL?.trim() || 'gpt-6-luna'

// Hard ceiling on tokens per sessions call — this caps reasoning + output
// COMBINED. With reasoning_effort 'minimal' (see runOnce) almost all of it is
// available for the JSON output, and OpenAI only bills tokens actually
// generated, so a generous ceiling is free insurance against truncation on a
// big week. A 1–2 week batch of fully-structured sessions is ~6–10k output
// tokens; 16k leaves comfortable headroom without inviting a runaway.
const SESSIONS_MAX_TOKENS = 16000

const SESSIONS_SYSTEM = `You are an elite triathlon coach laying out concrete
day-by-day sessions. Real triathletes do MORE than one session per day on key
training days. You must reach the weekly hours target — undershooting by more
than 10% is a failure. Respect the athlete's training days, preferred long-ride
/ long-run / rest days, the week's phase + focus, the per-week race context
provided, and the athlete's zones. Pre-injected sessions are FIXED — design
the rest of the week around them. Always return JSON that matches the schema
exactly — no preamble, no markdown fences.`

/* ──────────────────────────────────────────────────────────────────────────
 *  Plan-generation entry point
 * ──────────────────────────────────────────────────────────────────────── */

export type GeneratedPlanResult = {
  planId: number
  weeksCount: number
}

export async function generatePlan(
  userId: string,
  rawInput: unknown,
): Promise<GeneratedPlanResult> {
  await assertAiAvailable(userId)
  const input = planGenerationInputSchema.parse(rawInput)
  const { ctx, metrics } = await loadContext(userId, input)

  const onUsage: UsageCallback = (model, usage) =>
    logAiUsage(userId, 'plan', model, usage)

  // Deterministic skeleton owns phase + hoursTarget + isDeload + per-week
  // race context. The LLM doesn't choose periodisation any more.
  const skeleton = buildOutlineSkeleton({
    input,
    startDate: ctx.startDate,
    weeksCount: ctx.weeksCount,
    races: ctx.races.map((r) => ({
      id: r.id,
      name: r.name,
      raceDate: r.raceDate,
      priority: r.priority,
    })),
    history: ctx.history,
  })

  // Pre-inject diagnostic test sessions for any threshold the athlete hasn't
  // recorded. Tests are hard efforts, so they go in the first base/build week —
  // never a recovery/race/taper week (which week 1 can be after a recent race).
  const missingMetrics = detectMissingMetrics(metrics)
  const testWeek = pickDiagnosticWeek(skeleton)
  const diagnosticTests =
    testWeek !== null
      ? buildDiagnosticTests({ missing: missingMetrics, input, weekNumber: testWeek })
      : []

  // Rolling plans keep only the outline; each week is filled when it comes up
  // (./weekFill), which also places these tests in their week.
  if (input.fillMode === 'rolling') {
    return persistPlan(userId, input, ctx, skeleton, [], { fillMode: 'rolling', outline: skeleton, pendingTests: diagnosticTests })
  }

  const llmSessions = await generateSessions(ctx, input, skeleton, diagnosticTests, onUsage)

  // Merge: tests + LLM output, defensively dropping any test-type session the
  // model emitted in the diagnostic week (its slot is reserved).
  const merged: PlanSessionAi[] = [
    ...diagnosticTests,
    ...llmSessions.filter((s) => !(s.weekNumber === testWeek && s.type === 'test')),
  ]

  const floored = enforceMinSessionDurations(merged, skeleton)
  const balanced = enforceWeeklyVolume(floored, skeleton, input, ctx.history)
  const structured = normalizeStructure(balanced)

  return persistPlan(userId, input, ctx, skeleton, structured)
}

/* ──────────────────────────────────────────────────────────────────────────
 *  Min session duration enforcement (per-sport, phase-gated)
 * ──────────────────────────────────────────────────────────────────────── */

/**
 * Per-phase, per-sport minimum session durations. Build/peak/base on non-
 * deload weeks demand "real" sessions — the model used to pad volume with
 * 15-min swims and 30-min Z1 bikes that no triathlete would actually do.
 *
 * Deload, taper, race, and recovery weeks are intentionally absent so the
 * model can prescribe short shake-out / opener / mobility sessions when the
 * week calls for them.
 *
 * Tests and rest sessions are always exempt.
 */
const SESSION_FLOORS_MIN: Record<PlanPhase, Partial<Record<PlanSessionType, number>>> = {
  base: { swim: 35, run: 30, bike: 50, brick: 60, strength: 30 },
  build: { swim: 40, run: 35, bike: 60, brick: 75, strength: 30 },
  peak: { swim: 40, run: 35, bike: 60, brick: 75, strength: 30 },
  taper: {},
  race: {},
  recovery: {},
}

// Volume-guard bounds. CAP = the longest single session we'll ever extend a
// session to; FLOOR = the shortest we'll trim one to. Both are generous
// defaults that history can tighten.
const PER_SPORT_CAP_MIN: Record<string, number> = {
  bike: 360,
  run: 180,
  swim: 120,
  brick: 360,
  strength: 75,
  test: 90,
  rest: 0,
}
const PER_SPORT_FLOOR_MIN: Record<string, number> = {
  bike: 45,
  run: 30,
  swim: 30,
  brick: 60,
  strength: 30,
  test: 30,
  rest: 0,
}

/**
 * Effective per-session floor for a given week. On non-deload base/build/peak
 * weeks the phase-gated floor (SESSION_FLOORS_MIN) applies on top of any
 * baseline; elsewhere only the baseline holds. Single source of truth so the
 * volume guard's trim path can't undo what enforceMinSessionDurations did.
 */
function effectiveFloorMin(
  type: PlanSessionType,
  week: OutlineSkeletonWeek,
  baseline: number,
): number {
  if (week.isDeload) return baseline
  const phaseFloor = SESSION_FLOORS_MIN[week.phase][type]
  return phaseFloor ? Math.max(baseline, phaseFloor) : baseline
}

/**
 * The longest single session the volume guard may extend to when padding an
 * under-target week. Without history this is the generous per-sport default.
 * With history we anchor to the longest session the athlete has actually done,
 * then grow that allowance as the plan progresses — developing the long
 * ride/run over a block is the whole point, so week 1 allows ~1.3× the
 * demonstrated longest and each subsequent week adds ~6% (a 16-week build can
 * roughly double it). Always bounded by the per-sport default, never below the
 * per-sport floor.
 */
export function extensionCapMin(
  type: PlanSessionType,
  weekNumber: number,
  history: TrainingHistorySummary | null,
): number {
  const baseCap = PER_SPORT_CAP_MIN[type] ?? 180
  if (!history) return baseCap
  if (type !== 'swim' && type !== 'bike' && type !== 'run' && type !== 'strength') {
    return baseCap
  }
  const longest = history.perSport[type].longestSessionMin
  if (!longest || longest <= 0) return baseCap
  const floor = PER_SPORT_FLOOR_MIN[type] ?? 30
  const growth = 1.3 + 0.06 * Math.max(0, weekNumber - 1)
  return Math.min(baseCap, Math.max(longest * growth, floor))
}

function enforceMinSessionDurations(
  sessions: PlanSessionAi[],
  skeleton: OutlineSkeletonWeek[],
): PlanSessionAi[] {
  const weekByNum = new Map(skeleton.map((w) => [w.weekNumber, w]))
  return sessions.map((s) => {
    if (s.type === 'rest' || s.type === 'test') return s
    const week = weekByNum.get(s.weekNumber)
    if (!week || week.isDeload) return s
    const floor = effectiveFloorMin(s.type, week, 0)
    if (floor <= 0) return s
    const current = s.durationMin ?? 0
    if (current >= floor) return s
    // Structure normalization will rescale blocks to match the new duration.
    return { ...s, durationMin: floor }
  })
}

/* ──────────────────────────────────────────────────────────────────────────
 *  Structure normalization
 * ──────────────────────────────────────────────────────────────────────── */

/**
 * Post-process the LLM's block structure into something we can render and
 * compute against reliably. The model gets two things wrong predictably and
 * we'd rather fix them in code than pay for another round-trip:
 *
 *   - Single-block sessions: a 60-minute "Threshold 8×100" coming back as one
 *     "main" block. Visually flat, defeats the structured-workout UI. We split
 *     it into warmup + main (+ cooldown for ≥45 min).
 *   - Block durations that don't sum to the session duration. Models are bad
 *     at arithmetic; we rescale proportionally so the timeline math adds up.
 *
 * The schema still requires that some blocks exist on non-rest sessions —
 * those are the only failures we hand back to the model.
 */
function normalizeStructure(sessions: PlanSessionAi[]): PlanSessionAi[] {
  return sessions.map((s) => {
    if (s.type === 'rest') return s
    const duration = s.durationMin ?? 0
    const blocks = s.target?.structure?.blocks
    if (!blocks || blocks.length === 0 || duration <= 0) return s

    let next: SessionBlock[] = blocks
    if (blocks.length === 1) {
      next = splitSingleBlock(blocks[0]!, duration)
    }
    next = rescaleBlocks(next, duration)

    return {
      ...s,
      target: { ...s.target, structure: { blocks: next } },
    }
  })
}

function splitSingleBlock(b: SessionBlock, duration: number): SessionBlock[] {
  const includeCooldown = duration >= 45
  const wu = Math.max(5, Math.round(duration * 0.15))
  const cd = includeCooldown ? Math.max(5, Math.round(duration * 0.1)) : 0
  const main = Math.max(1, duration - wu - cd)
  const easyTarget = { zone: 'Z1-Z2', rpe: 3, notes: 'Easy progressive' }
  const out: SessionBlock[] = [
    { kind: 'warmup', label: 'Warm-up', durationMin: wu, target: easyTarget },
    {
      kind: b.kind === 'set' ? 'set' : 'main',
      label: b.label ?? 'Main set',
      durationMin: main,
      target: b.target,
      reps: b.reps,
    },
  ]
  if (includeCooldown) {
    out.push({
      kind: 'cooldown',
      label: 'Cool-down',
      durationMin: cd,
      target: { zone: 'Z1', rpe: 2 },
    })
  }
  return out
}

function rescaleBlocks(blocks: SessionBlock[], total: number): SessionBlock[] {
  const sum = blocks.reduce((acc, b) => acc + (b.durationMin ?? 0), 0)
  if (sum === total || sum === 0) return blocks

  const scale = total / sum
  const scaled = blocks.map((b) => ({
    ...b,
    durationMin: Math.max(1, Math.round((b.durationMin ?? 0) * scale)),
  }))
  // Absorb rounding drift into the largest non-rep block. Touching a `reps`
  // block would break the count × steps invariant the renderer depends on.
  const scaledSum = scaled.reduce((acc, b) => acc + b.durationMin, 0)
  const drift = total - scaledSum
  if (drift !== 0) {
    let targetIdx = -1
    let max = -1
    scaled.forEach((b, i) => {
      if (b.reps) return
      if (b.durationMin > max) {
        max = b.durationMin
        targetIdx = i
      }
    })
    if (targetIdx >= 0) {
      scaled[targetIdx] = {
        ...scaled[targetIdx]!,
        durationMin: Math.max(1, scaled[targetIdx]!.durationMin + drift),
      }
    }
  }
  return scaled
}

/* ──────────────────────────────────────────────────────────────────────────
 *  Weekly volume guard
 * ──────────────────────────────────────────────────────────────────────── */

/**
 * Last-mile volume guard. The LLM mis-sizes weeks in both directions: it
 * undershoots when it's "too cautious" (extend endurance sessions up to a cap)
 * and overshoots when it stacks too many big efforts (trim back endurance
 * sessions). Either way the week needs to land inside 92-110% of target —
 * outside that band the periodisation story breaks and the WeekHero UI starts
 * showing scary "+25% over target" badges on weeks that should be normal.
 *
 * Race + taper weeks are skipped: padding them adds load right when the
 * athlete should be unloading, and trimming them is unnecessary because the
 * skeleton already calls for low volume.
 */
function enforceWeeklyVolume(
  sessions: PlanSessionAi[],
  weeks: OutlineSkeletonWeek[],
  input: PlanGenerationInput,
  history: TrainingHistorySummary | null,
): PlanSessionAi[] {
  const capFor = (type: PlanSessionType, weekNumber: number): number =>
    extensionCapMin(type, weekNumber, history)
  const out = sessions.map((s) => ({ ...s }))

  for (const week of weeks) {
    if (week.phase === 'race' || week.phase === 'taper') continue
    const target = Math.round(week.hoursTarget * 60)
    const min = Math.round(target * 0.92)
    const max = Math.round(target * 1.1)

    const idxs = out
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.weekNumber === week.weekNumber)
    let total = idxs.reduce((sum, { s }) => sum + (s.durationMin ?? 0), 0)

    // Overshoot path: trim endurance sessions back toward target. We only
    // shorten Z1/Z2 work — quality intervals stay intact because reducing them
    // changes the training stimulus entirely.
    if (total > max) {
      const endurance = idxs
        .filter(({ s }) => {
          const t = (s.target ?? {}) as Record<string, unknown>
          const zone = String(t.zone ?? '').toLowerCase()
          const rpe = typeof t.rpe === 'number' ? t.rpe : null
          const isEasy =
            /z1|z2|easy|endurance|aerobic/.test(zone) ||
            (rpe !== null && rpe <= 4) ||
            !zone
          return (
            isEasy && s.type !== 'rest' && s.type !== 'strength' && s.type !== 'test'
          )
        })
        .sort((a, b) => (b.s.durationMin ?? 0) - (a.s.durationMin ?? 0))

      for (const { s } of endurance) {
        if (total <= max) break
        // Respect the phase-gated floor too, so trimming an over-volume build
        // week can't shrink a bike below the 60-min minimum we just enforced.
        const floor = effectiveFloorMin(s.type, week, PER_SPORT_FLOOR_MIN[s.type] ?? 30)
        const current = s.durationMin ?? 0
        if (current <= floor) continue
        const excess = total - target
        const trim = Math.min(current - floor, Math.max(15, excess))
        s.durationMin = current - trim
        total -= trim
      }
      // Trim landed us inside the band — done with this week.
      if (total >= min && total <= max) continue
    }

    if (total >= min) continue

    // Walk endurance-looking sessions in size order and extend them until we
    // hit the cap. Endurance = Z1/Z2/easy/endurance keyword, or no zone set.
    const endurance = idxs
      .filter(({ s }) => {
        const target = (s.target ?? {}) as Record<string, unknown>
        const zone = String(target.zone ?? '').toLowerCase()
        const rpe = typeof target.rpe === 'number' ? target.rpe : null
        const isEasy =
          /z1|z2|easy|endurance|aerobic/.test(zone) ||
          (rpe !== null && rpe <= 4) ||
          !zone
        return (
          isEasy && s.type !== 'rest' && s.type !== 'strength' && s.type !== 'test'
        )
      })
      .sort((a, b) => (b.s.durationMin ?? 0) - (a.s.durationMin ?? 0))

    for (const { s } of endurance) {
      if (total >= min) break
      const cap = capFor(s.type, week.weekNumber)
      const current = s.durationMin ?? 0
      if (current >= cap) continue
      const needed = min - total
      const add = Math.min(cap - current, Math.max(15, needed))
      s.durationMin = current + add
      total += add
    }

    // If we still can't get there with just extending, mirror the long ride
    // into an extra easy spin on the rest-of-week. Defensive: many users want
    // big volumes our model is too shy to plan.
    if (total < min) {
      const longRideDay = (
        {
          monday: 1,
          tuesday: 2,
          wednesday: 3,
          thursday: 4,
          friday: 5,
          saturday: 6,
          sunday: 7,
        } as const
      )[input.preferredLongRideDay]
      const slot = endurance[0]?.s
      if (slot) {
        const extraDay = pickFreeDay(out, week.weekNumber, input, longRideDay)
        if (extraDay !== null) {
          // Bound the synthesised spin by the history-aware bike cap too, so a
          // beginner doesn't get a 2-hour auto-spin they can't sustain.
          const spinCeiling = Math.min(120, capFor('bike', week.weekNumber))
          const add = Math.min(spinCeiling, Math.max(45, min - total))
          // Synthesise a structured workout so the auto-inserted session
          // renders the same as model-generated ones. Without this it'd show
          // up as a flat slab in the UI — defeats the structured-workout work.
          const wu = Math.max(5, Math.round(add * 0.15))
          const cd = Math.max(5, Math.round(add * 0.1))
          const mainMin = Math.max(1, add - wu - cd)
          out.push({
            weekNumber: week.weekNumber,
            dayOfWeek: extraDay,
            sessionKey: `auto_w${week.weekNumber}_d${extraDay}_recovery`,
            type: 'bike',
            title: 'Aerobic spin (auto-balanced)',
            description: 'Auto-inserted by the volume guard to hit the weekly hours target.',
            durationMin: add,
            target: {
              zone: 'Z2',
              rpe: 3,
              notes: 'Easy endurance — stay conversational.',
              structure: {
                blocks: [
                  { kind: 'warmup', label: 'Spin up', durationMin: wu, target: { zone: 'Z1-Z2', rpe: 2 } },
                  { kind: 'main', label: 'Steady aerobic', durationMin: mainMin, target: { zone: 'Z2', rpe: 3 } },
                  { kind: 'cooldown', label: 'Easy spin', durationMin: cd, target: { zone: 'Z1', rpe: 2 } },
                ],
              },
            },
          })
          total += add
        }
      }
    }
  }

  return out
}

function pickFreeDay(
  sessions: PlanSessionAi[],
  weekNumber: number,
  input: PlanGenerationInput,
  excludeDay: number | undefined,
): number | null {
  const dayMap = {
    monday: 1,
    tuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6,
    sunday: 7,
  } as const
  const allowed = new Set<number>(input.availableDays.map((d) => dayMap[d]))
  const restDay: number = dayMap[input.preferredRestDay]
  allowed.delete(restDay)
  if (excludeDay !== undefined) allowed.delete(excludeDay)
  const counts = new Map<number, number>()
  for (const s of sessions) {
    if (s.weekNumber !== weekNumber) continue
    counts.set(s.dayOfWeek, (counts.get(s.dayOfWeek) ?? 0) + 1)
  }
  const candidates = [...allowed].sort(
    (a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0),
  )
  return candidates[0] ?? null
}

/* ──────────────────────────────────────────────────────────────────────────
 *  Context loader
 * ──────────────────────────────────────────────────────────────────────── */

export async function loadContext(
  userId: string,
  input: PlanGenerationInput,
): Promise<{ ctx: GenerationContext; metrics: AthleteMetricsInput }> {
  const db = useDb()
  const [profileRow, metricsRow, raceRows, history, reviewSignals] = await Promise.all([
    db.query.athleteProfiles.findFirst({
      where: eq(schema.athleteProfiles.userId, userId),
    }),
    db.query.athleteMetrics.findFirst({
      where: eq(schema.athleteMetrics.userId, userId),
    }),
    db.query.races.findMany({ where: eq(schema.races.userId, userId) }),
    buildTrainingHistory(userId),
    summarizeRecentReviews(userId),
  ])
  const profile = (profileRow?.payload ?? {}) as AthleteProfileInput
  const metrics = (metricsRow?.payload ?? {}) as AthleteMetricsInput

  for (const r of input.races) {
    if (!raceRows.find((dbRow) => dbRow.id === r.raceId)) {
      throw createError({
        statusCode: 400,
        statusMessage: `Race ${r.raceId} not found.`,
      })
    }
  }

  return { ctx: buildContext(input, raceRows, profile, metrics, history, reviewSignals), metrics }
}

/* ──────────────────────────────────────────────────────────────────────────
 *  Sessions pass — per-phase blocks
 * ──────────────────────────────────────────────────────────────────────── */

type WeekBlock = {
  startWeek: number
  endWeek: number
  weeks: OutlineSkeletonWeek[]
}

/**
 * Group consecutive weeks of the same phase into a single LLM call. Keeps the
 * model focused (it sees only the weeks it has to fill), and caps batch size
 * at 2 weeks so each response stays small and comfortably inside the token
 * budget. Smaller batches also mean a single failed call wastes far less spend
 * — the dominant cost is output/reasoning tokens, not the (cheap) repeated
 * input prompt.
 */
function partitionWeeksIntoBlocks(weeks: OutlineSkeletonWeek[]): WeekBlock[] {
  const blocks: WeekBlock[] = []
  let current: OutlineSkeletonWeek[] = []
  let currentPhase: string | null = null

  const flush = () => {
    if (!current.length) return
    blocks.push({
      startWeek: current[0]!.weekNumber,
      endWeek: current[current.length - 1]!.weekNumber,
      weeks: current,
    })
    current = []
  }

  for (const w of weeks) {
    if (currentPhase === null || w.phase !== currentPhase || current.length >= 2) {
      flush()
      currentPhase = w.phase
    }
    current.push(w)
  }
  flush()
  return blocks
}

async function generateSessions(
  ctx: GenerationContext,
  input: PlanGenerationInput,
  skeleton: OutlineSkeletonWeek[],
  preInjected: PlanSessionAi[],
  onUsage?: UsageCallback,
): Promise<PlanSessionAi[]> {
  const openai = useOpenAi()
  const blocks = partitionWeeksIntoBlocks(skeleton)

  const all: PlanSessionAi[] = []
  let completedBlocks = 0
  for (const block of blocks) {
    const blockPreInjected = preInjected.filter(
      (s) => s.weekNumber >= block.startWeek && s.weekNumber <= block.endWeek,
    )
    try {
      const blockSessions = await generateSessionsForBlock(
        openai,
        ctx,
        input,
        block,
        blockPreInjected,
        onUsage,
      )
      all.push(...blockSessions)
      completedBlocks++
    } catch (err) {
      // A block failed (network, or validation given up after the retry). The
      // whole plan is about to be thrown away unsaved — dump what we DID get so
      // far to the console so the failure is debuggable instead of invisible.
      logPartialProgress(all, blocks, completedBlocks, block, err)
      throw err
    }
  }
  return all
}

/**
 * Console-only post-mortem for a failed generation. We deliberately do NOT
 * persist anything (a plan with missing weeks is unusable); this just makes the
 * wasted work visible: which block died, how far we got, the per-week session
 * tally, and the raw session JSON so it can be inspected or replayed by hand.
 */
function logPartialProgress(
  sessions: PlanSessionAi[],
  blocks: WeekBlock[],
  completedBlocks: number,
  failedBlock: WeekBlock,
  err: unknown,
): void {
  const failedIdx = blocks.indexOf(failedBlock) + 1
  console.error(
    '[plan/generate] ✗ FAILED on block weeks %d-%d (block %d/%d) — %s',
    failedBlock.startWeek,
    failedBlock.endWeek,
    failedIdx,
    blocks.length,
    err instanceof Error ? err.message : String(err),
  )

  if (sessions.length === 0) {
    console.error('[plan/generate] partial progress: nothing generated yet (NOT saved).')
    return
  }

  // Per-week tally: session count + summed minutes, in week order.
  const byWeek = new Map<number, { count: number; minutes: number }>()
  for (const s of sessions) {
    const acc = byWeek.get(s.weekNumber) ?? { count: 0, minutes: 0 }
    acc.count++
    acc.minutes += s.durationMin ?? 0
    byWeek.set(s.weekNumber, acc)
  }
  const weekNums = [...byWeek.keys()].sort((a, b) => a - b)
  console.error(
    '[plan/generate] partial progress: %d/%d blocks done, %d sessions across weeks %d-%d (NOT saved):',
    completedBlocks,
    blocks.length,
    sessions.length,
    weekNums[0],
    weekNums[weekNums.length - 1],
  )
  for (const wn of weekNums) {
    const w = byWeek.get(wn)!
    console.error('[plan/generate]   week %d: %d sessions, %d min', wn, w.count, w.minutes)
  }

  // Raw payload last so the summary stays readable up top.
  console.error(
    '[plan/generate] partial sessions JSON (NOT saved):\n%s',
    JSON.stringify(sessions, null, 2),
  )
}

function formatRaceContextLines(ctx: WeekRaceContext): string[] {
  const lines: string[] = []
  for (const r of ctx.racesThisWeek) {
    lines.push(
      `RACE THIS WEEK on day ${r.dayOfWeek} (1=Mon..7=Sun): ${r.name} — ${r.priority}-priority.`,
    )
  }
  // Surface only the freshest past race if it's recent — older races are noise.
  const recent = ctx.racesBefore[0]
  if (recent && recent.daysAgo <= 21) {
    lines.push(
      `Recently raced: ${recent.name} (${recent.priority}) — finished ${recent.daysAgo} days before this week starts. Do NOT refer to it as "upcoming".`,
    )
  }
  // Only the next race ahead; later races aren't actionable for this week's design.
  const upcoming = ctx.racesAhead[0]
  if (upcoming) {
    lines.push(
      `Next race: ${upcoming.name} (${upcoming.priority}) in ${upcoming.weeksAway} weeks.`,
    )
  }
  return lines
}

export function formatWeekBrief(w: OutlineSkeletonWeek): string {
  const phaseLabel = PHASE_LABELS[w.phase]
  const flags: string[] = []
  if (w.isRaceWeek) flags.push('RACE WEEK')
  else if (w.isDeload) flags.push('deload')
  const flagsStr = flags.length ? ` · ${flags.join(' · ')}` : ''
  const header = `- Week ${w.weekNumber} · ${phaseLabel} · target ${w.hoursTarget}h · focus: ${w.focus}${flagsStr}`
  const raceLines = formatRaceContextLines(w.raceContext).map((l) => `    · ${l}`)
  const notesLine = w.notes ? [`    · notes: ${w.notes}`] : []
  return [header, ...raceLines, ...notesLine].join('\n')
}

async function generateSessionsForBlock(
  openai: ReturnType<typeof useOpenAi>,
  ctx: GenerationContext,
  input: PlanGenerationInput,
  block: WeekBlock,
  preInjected: PlanSessionAi[],
  onUsage?: UsageCallback,
): Promise<PlanSessionAi[]> {
  const weekLines = block.weeks.map(formatWeekBrief).join('\n')

  // Per-week minute targets + minimum session counts so the model can self-
  // check against numbers, not vague language.
  const weekTargets = block.weeks.map((w) => {
    const targetMin = Math.round(w.hoursTarget * 60)
    const minMin = Math.round(targetMin * 0.92)
    const maxMin = Math.round(targetMin * 1.08)
    const minSessions =
      w.phase === 'race'
        ? 3
        : Math.max(5, Math.min(14, Math.round(4 + w.hoursTarget * 0.55)))
    return {
      weekNumber: w.weekNumber,
      targetMin,
      minMin,
      maxMin,
      minSessions,
      phase: w.phase,
    }
  })

  const weekTargetsLines = weekTargets
    .map(
      (w) =>
        `- Week ${w.weekNumber} (${w.phase}): aim for ${w.targetMin} min total (${w.minMin}–${w.maxMin} min). Use ≥ ${w.minSessions} sessions.`,
    )
    .join('\n')

  // Pre-injected sessions are FIXED — surface them and the time they consume
  // so the LLM doesn't over-schedule the days they occupy.
  const preInjectedSection = preInjected.length
    ? [
        '## Pre-injected sessions in this batch (FIXED — do NOT regenerate)',
        ...preInjected.map(
          (s) =>
            `- Week ${s.weekNumber} day ${s.dayOfWeek}: "${s.title}" — ${s.durationMin ?? 0} min, type=${s.type}. Counts toward the week's volume.`,
        ),
        '',
        'These sessions are already placed. Design the rest of the week AROUND them:',
        '- The day BEFORE each test should be light (≤45 min easy aerobic, or rest).',
        '- The day AFTER each test should be easy aerobic only (no quality).',
        '- Do NOT add another hard or long session on a test day — a short easy second session (e.g. recovery swim) is the most you should stack.',
        `- NEVER output a \`type: "test"\` session for week ${preInjected[0]!.weekNumber} — those slots are reserved.`,
        '- Account for the pre-injected minutes when matching the weekly target.',
        '',
      ].join('\n')
    : ''

  const trainingDays = input.availableDays
  const dayMap = {
    monday: 1,
    tuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6,
    sunday: 7,
  } as const
  const trainingDayNumbers = trainingDays.map((d) => dayMap[d])
  const doubleDaySuggestions =
    trainingDayNumbers.length >= 4
      ? Math.max(2, Math.min(4, Math.floor(trainingDays.length / 2)))
      : 1

  const userPrompt = [
    ctx.prompt,
    '',
    '# Task',
    `Fill out the day-by-day sessions for weeks ${block.startWeek}..${block.endWeek}.`,
    '',
    '## Week briefs (race context is authoritative — trust the dates over your priors)',
    weekLines,
    '',
    '## Per-week volume targets (in minutes — this is the contract)',
    weekTargetsLines,
    '',
    preInjectedSection,
    '## Day plan',
    `- Training days: ${trainingDays.join(', ')} (ISO ${trainingDayNumbers.join(', ')}).`,
    `- Long ride: ${input.preferredLongRideDay} (typically 2.5–4.5h depending on phase).`,
    `- Long run: ${input.preferredLongRunDay} (typically 60–150 min depending on phase).`,
    `- Rest day: ${input.preferredRestDay} — emit zero sessions for that day.`,
    '',
    '## Session structure (MANDATORY — this is what real triathletes do)',
    `- **Double-session days**: At least ${doubleDaySuggestions} weekday(s) should have TWO sessions (AM + PM). Use different sessionKeys like "tue_am_swim" + "tue_pm_run". This is how you reach the volume target without absurdly long single sessions.`,
    `- **Sport rotation per week**: A normal week has roughly 2–3 swims, 2–3 bikes, 3–4 runs, and 1–2 strength. Adjust for the athlete's phase + race distance. If the goal race is marked RUN-ONLY or CYCLING-ONLY, build the week around that discipline (more of its sessions and a long session of its type), keep the other sports at maintenance volume, and skip bricks and race-specific swim work.`,
    `- **Brick sessions**: On peak/build weekends, schedule a brick (bike→run, type="brick") after the long ride. Set durationMin to bike + run total.`,
    `- **Quality + recovery balance**: Per week put 2 hard interval days (1 bike + 1 run typical), 1 tempo / threshold session, and the rest aerobic. Never two hard sessions back-to-back on the same day.`,
    `- **Race week**: very light, opener sessions only. Race day itself emits ONE session with type matching the dominant discipline (or "brick" for triathlon) and title "RACE: <name>" — its duration is the expected race duration.`,
    '',
    '## Minimum session lengths (build / peak / base, non-deload weeks)',
    '- swim ≥ 40 min · run ≥ 35 min · bike ≥ 60 min · brick ≥ 75 min · strength ≥ 30 min.',
    '- These floors EXIST to prevent useless filler sessions (15-min swims, 30-min Z1 spins). If you need to absorb more volume, lengthen the long ride/long run, not stack tiny sessions.',
    '- On deload, taper, recovery, or race weeks, shorter shake-out / opener / mobility sessions ARE fine.',
    '',
    '## Field rules',
    `- type ∈ {swim, bike, run, strength, brick, rest, test}. NEVER use "race" as a type — race-day session uses the discipline type and title "RACE: <name>".`,
    `- dayOfWeek uses ISO numbering: 1=Mon … 7=Sun.`,
    `- sessionKey is stable & descriptive: lowercase snake_case, e.g. "wed_am_swim_threshold", "sat_long_ride".`,
    `- durationMin is REQUIRED (positive integer). Sum of all sessions in a week must land inside its min–max range.`,
    `- target should include zone (e.g. "Z2", "Z4"), an intensity cue (power range, pace range, or HR range), an "intervals" string when applicable, and an RPE 1–10.`,
    '',
    '## Structured workout (MANDATORY for every non-rest session)',
    `Every session except pure rest must include target.structure.blocks — a structured`,
    `breakdown the athlete will follow during the workout. This replaces vague text.`,
    '',
    `Block kinds:`,
    `- "warmup" — easy ramp before work begins`,
    `- "main" — single sustained block (e.g. a tempo, long endurance, easy spin)`,
    `- "set" — interval/repeated block; uses the "reps" field`,
    `- "cooldown" — easy ramp after the work`,
    `- "rest" — only for full rest sessions (rare)`,
    '',
    `Each block must include durationMin (integer) and a target with at least one of`,
    `{ zone, pace, power, heartRate, rpe }. Use concrete ranges, not vague labels.`,
    '',
    `For "set" blocks, fill the "reps" field with { count, steps[] } where each step is`,
    `one segment of the rep (e.g. 1 minute hard + 1 minute easy = 2 steps). The block's`,
    `durationMin must equal count × sum(steps[].durationMin).`,
    '',
    `Sum of all blocks' durationMin in a session MUST equal the session's durationMin.`,
    '',
    '## Before returning',
    `Aim for each week's target minute range and give every non-rest session a target.structure.blocks breakdown. Minor volume or block-sum drift is corrected automatically after generation, so do NOT iterate trying to nail exact totals — one clean pass is enough.`,
    `Re-read the race context lines above: if a race finished before a given week, never describe it as "upcoming".`,
    '',
    '## Output schema (with structured workout examples)',
    `{`,
    `  "sessions": [`,
    `    {`,
    `      "weekNumber": 1,`,
    `      "dayOfWeek": 2,`,
    `      "sessionKey": "tue_am_swim_threshold",`,
    `      "type": "swim",`,
    `      "title": "Threshold 8×100",`,
    `      "description": "Quality swim — hold CSS pace through the set.",`,
    `      "durationMin": 60,`,
    `      "target": {`,
    `        "zone": "T-pace",`,
    `        "rpe": 7,`,
    `        "structure": {`,
    `          "blocks": [`,
    `            { "kind": "warmup", "label": "Easy + drills",  "durationMin": 12, "target": { "zone": "Z1", "pace": "+15-20s/100m", "rpe": 3 } },`,
    `            { "kind": "set", "label": "8 × 100 @ CSS / r:15\\"", "durationMin": 32,`,
    `              "target": { "zone": "T-pace", "rpe": 8 },`,
    `              "reps": { "count": 8, "steps": [`,
    `                { "label": "100m @ CSS",  "durationMin": 3, "target": { "zone": "T-pace", "pace": "1:35/100m", "rpe": 8 } },`,
    `                { "label": "15s rest",    "durationMin": 1, "target": { "zone": "Z1", "rpe": 1, "notes": "Hang at wall" } }`,
    `              ] } },`,
    `            { "kind": "cooldown", "label": "Easy choice", "durationMin": 16, "target": { "zone": "Z1", "rpe": 2 } }`,
    `          ]`,
    `        }`,
    `      }`,
    `    }`,
    `  ]`,
    `}`,
  ].join('\n')

  let batch = await callJson({
    openai,
    model: SESSIONS_MODEL,
    system: SESSIONS_SYSTEM,
    user: userPrompt,
    schema: planSessionsBatchSchema,
    label: `sessions for weeks ${block.startWeek}-${block.endWeek}`,
    maxTokens: SESSIONS_MAX_TOKENS,
    onUsage,
  })

  // Cost guard: a repair call effectively doubles the price of this block, so
  // we only trigger one for the worst LLM failure — weeks that came back with
  // ZERO sessions. Weeks that are merely a session or two below `minSessions`
  // get filled by the volume guard (which can pad endurance sessions and
  // synthesise a recovery spin), without paying for another OpenAI round-trip.
  // Pre-injected sessions also count toward the "any sessions" check — we
  // don't repair a week that has tests but no LLM-generated sessions, since
  // the volume guard will fill it in for free.
  const emptyWeeks = weekTargets.filter((w) => {
    const llmCount = batch.sessions.filter(
      (s) => s.weekNumber === w.weekNumber && s.type !== 'rest',
    ).length
    const preCount = preInjected.filter(
      (s) => s.weekNumber === w.weekNumber && s.type !== 'rest',
    ).length
    return llmCount + preCount === 0
  })
  if (emptyWeeks.length > 0) {
    const detail = emptyWeeks
      .map(
        (w) =>
          `- Week ${w.weekNumber}: zero sessions returned (need at least ${w.minSessions}, target ${w.targetMin} min).`,
      )
      .join('\n')
    console.warn(
      '[plan/generate] block %d-%d had %d empty week(s); spending one repair call.',
      block.startWeek,
      block.endWeek,
      emptyWeeks.length,
    )
    const repairPrompt = [
      userPrompt,
      '',
      '## Your previous response was incomplete',
      'Some weeks came back EMPTY:',
      detail,
      '',
      'Return the FULL batch again, keeping every session you already produced',
      'for the other weeks, and filling these empty weeks to their minimum',
      'session count and target minutes. Every non-rest session must include',
      'target.structure.blocks.',
    ].join('\n')
    batch = await callJson({
      openai,
      model: SESSIONS_MODEL,
      system: SESSIONS_SYSTEM,
      user: repairPrompt,
      schema: planSessionsBatchSchema,
      label: `sessions repair for weeks ${block.startWeek}-${block.endWeek}`,
      maxTokens: SESSIONS_MAX_TOKENS,
      onUsage,
    })
  }

  // Drop sessions outside this block range — the model occasionally bleeds.
  return batch.sessions.filter(
    (s) => s.weekNumber >= block.startWeek && s.weekNumber <= block.endWeek,
  )
}

/* ──────────────────────────────────────────────────────────────────────────
 *  Persistence
 * ──────────────────────────────────────────────────────────────────────── */

async function persistPlan(
  userId: string,
  input: PlanGenerationInput,
  ctx: GenerationContext,
  skeleton: OutlineSkeletonWeek[],
  sessions: PlanSessionAi[],
  extraMeta: Record<string, unknown> = {},
): Promise<GeneratedPlanResult> {
  const db = useDb()
  const summary = renderPlanSummary({
    weeks: skeleton,
    races: ctx.races.map((r) => ({
      id: r.id,
      name: r.name,
      raceDate: r.raceDate,
      priority: r.priority,
    })),
    periodization: input.periodization,
    weeklyHoursTarget: input.weeklyHoursTarget,
  })

  return await db.transaction(async (tx) => {
    await tx
      .update(schema.trainingPlans)
      .set({ status: 'archived' })
      .where(
        and(
          eq(schema.trainingPlans.userId, userId),
          eq(schema.trainingPlans.status, 'active'),
        ),
      )

    const aRace = ctx.races.find((r) => r.priority === 'A')!
    const planName = `${aRace.name} block — ${ctx.weeksCount} wk`

    const [plan] = await tx
      .insert(schema.trainingPlans)
      .values({
        userId,
        name: planName,
        startDate: ctx.startDate,
        endDate: ctx.endDate,
        weeksCount: ctx.weeksCount,
        status: 'active',
        generatedBy: 'ai',
        generationInput: input as unknown as Record<string, unknown>,
        generationMeta: {
          summary,
          models: { sessions: SESSIONS_MODEL },
          personalisation: ctx.history
            ? {
                weeksWithData: ctx.history.weeksWithData,
                historyAvgHours: ctx.history.weekly.avgHours,
                historyPeakHours: ctx.history.weekly.peakHours,
                volumeRampApplied: shouldRampVolume(ctx.history, input.weeklyHoursTarget),
              }
            : null,
          createdAt: new Date().toISOString(),
          ...extraMeta,
        },
      })
      .returning()
    if (!plan) throw new Error('Failed to insert training plan')

    await tx.insert(schema.planRaces).values(
      input.races.map((r) => ({
        planId: plan.id,
        raceId: r.raceId,
        priority: r.priority,
      })),
    )

    await tx.insert(schema.planWeeks).values(
      skeleton.map((w) => ({
        planId: plan.id,
        weekNumber: w.weekNumber,
        phase: w.phase,
        targetLoad: Math.round(w.hoursTarget * 60),
        focus: w.focus,
        notes: w.notes ?? null,
      })),
    )

    if (sessions.length) {
      const startDate = parseISO(ctx.startDate) // always a Monday — see buildContext.
      await tx.insert(schema.planSessions).values(
        sessions.map((s) => {
          const dayOffset = (s.weekNumber - 1) * 7 + (s.dayOfWeek - 1)
          const scheduled = addDays(startDate, dayOffset)
          return {
            planId: plan.id,
            weekNumber: s.weekNumber,
            dayOfWeek: s.dayOfWeek,
            sessionKey: s.sessionKey,
            type: s.type,
            title: s.title,
            description: s.description ?? null,
            durationMin: s.durationMin ?? null,
            target: (s.target ?? {}) as Record<string, unknown>,
            scheduledDate: isoDate(scheduled),
            source: 'plan' as const,
          }
        }),
      )
    }

    return { planId: plan.id, weeksCount: ctx.weeksCount }
  })
}

/* ──────────────────────────────────────────────────────────────────────────
 *  OpenAI plumbing
 * ──────────────────────────────────────────────────────────────────────── */

type CallJsonArgs<S extends z.ZodTypeAny> = {
  openai: ReturnType<typeof useOpenAi>
  model: string
  system: string
  user: string
  schema: S
  label: string
  maxTokens: number
  onUsage?: UsageCallback
}

/**
 * Single round-trip wrapper: requests JSON output, parses, validates with Zod,
 * and on validation failure retries once with the error appended so the model
 * can self-correct. Each attempt calls `onUsage` for cost tracking.
 */
async function callJson<S extends z.ZodTypeAny>(args: CallJsonArgs<S>): Promise<z.infer<S>> {
  const { openai, model, system, user, schema: zSchema, label, maxTokens, onUsage } = args

  const first = await runOnce(openai, model, system, user, maxTokens)
  onUsage?.(model, first.usage)
  const parsed = zSchema.safeParse(first.json)
  if (parsed.success) return parsed.data

  const firstIssues = parsed.error.issues
  const firstFlat = parsed.error.flatten()
  console.warn(
    '[plan/generate] %s: zod validation failed on attempt 1 (%d issues). Retrying with error feedback.',
    label,
    firstIssues.length,
  )
  for (const issue of firstIssues.slice(0, 20)) {
    console.warn(
      '  - path=%s code=%s msg=%s',
      issue.path.join('.') || '(root)',
      issue.code,
      issue.message,
    )
  }
  if (firstIssues.length > 20) {
    console.warn('  - …and %d more issues suppressed', firstIssues.length - 20)
  }

  // Suppress unused-warning on firstFlat — kept for parity with retry branch.
  void firstFlat

  const issueLines = firstIssues.slice(0, 12).map((issue) => {
    const path = issue.path.join('.') || '(root)'
    const msg = issue.message.length > 200 ? issue.message.slice(0, 200) + '…' : issue.message
    return `- ${path}: ${msg}`
  })
  if (firstIssues.length > 12) {
    issueLines.push(
      `- …and ${firstIssues.length - 12} more similar issues — fix the pattern, not just these examples.`,
    )
  }
  const retry = await runOnce(
    openai,
    model,
    system,
    `${user}\n\n## Previous attempt failed validation\nYour last response did not match the schema. Fix these and return the corrected JSON object. No prose.\n${issueLines.join('\n')}`,
    maxTokens,
  )
  onUsage?.(model, retry.usage)
  const reparsed = zSchema.safeParse(retry.json)
  if (reparsed.success) return reparsed.data

  const retryIssues = reparsed.error.issues
  const retryFlat = reparsed.error.flatten()
  console.error(
    '[plan/generate] %s: zod validation failed AGAIN on attempt 2 (%d issues). Giving up.',
    label,
    retryIssues.length,
  )
  for (const issue of retryIssues.slice(0, 20)) {
    console.error(
      '  - path=%s code=%s msg=%s',
      issue.path.join('.') || '(root)',
      issue.code,
      issue.message,
    )
  }
  if (retryIssues.length > 20) {
    console.error('  - …and %d more issues suppressed', retryIssues.length - 20)
  }

  throw createError({
    statusCode: 502,
    statusMessage: `AI ${label} validation failed`,
    data: { issues: retryFlat },
  })
}

/**
 * Network-level transient errors worth retrying. A dropped socket
 * (ECONNRESET), a refused/aborted connection, DNS hiccup, or an undici socket
 * error is an infra blip, not a problem with our request — the model produced
 * nothing, so retrying is safe and (unlike letting it throw) doesn't waste the
 * spend on every block we already generated for this plan.
 */
const OPENAI_RETRYABLE_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
])

function isTransientOpenAiError(err: unknown): boolean {
  // Covers ECONNRESET, socket hang-ups, and our own client timeout
  // (APIConnectionTimeoutError extends APIConnectionError).
  if (err instanceof OpenAI.APIConnectionError) return true
  const status = (err as { status?: number } | null)?.status
  if (typeof status === 'number') {
    // 429 (rate limit) and 5xx are transient; other 4xx mean the request is
    // wrong and retrying just re-buys the same error.
    return status === 408 || status === 409 || status === 429 || status >= 500
  }
  const code =
    (err as { code?: string } | null)?.code ??
    (err as { cause?: { code?: string } } | null)?.cause?.code
  if (code && OPENAI_RETRYABLE_CODES.has(code)) return true
  const msg = err instanceof Error ? err.message : String(err)
  return /econnreset|socket hang up|connection error|fetch failed|network|etimedout/i.test(msg)
}

/**
 * Bounded, logged retry around the OpenAI call. The client itself keeps
 * maxRetries: 0 (see ./openai) so retry policy lives here, where the backoff
 * and reasons are visible. Only transient network/infra errors are retried; a
 * 400/401/422 fails fast. Capped at 3 attempts so a real OpenAI outage surfaces
 * quickly instead of looping and stacking spend.
 */
export async function createChatWithRetry(
  openai: ReturnType<typeof useOpenAi>,
  params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
  label: string,
): Promise<OpenAI.Chat.Completions.ChatCompletion> {
  const maxAttempts = 3
  let lastErr: unknown
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await openai.chat.completions.create(params)
    } catch (err) {
      lastErr = err
      if (attempt === maxAttempts || !isTransientOpenAiError(err)) break
      const backoffMs =
        Math.min(8000, 800 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 400)
      console.warn(
        '[plan/generate] transient OpenAI error on %s (attempt %d/%d): %s — retrying in %dms',
        label,
        attempt,
        maxAttempts,
        err instanceof Error ? err.message : String(err),
        backoffMs,
      )
      await new Promise((resolve) => setTimeout(resolve, backoffMs))
    }
  }
  throw lastErr
}

async function runOnce(
  openai: ReturnType<typeof useOpenAi>,
  model: string,
  system: string,
  user: string,
  maxTokens: number,
): Promise<{ json: unknown; raw: string; usage: AiUsageInfo }> {
  // gpt-5 family rejects any non-default `temperature` (must be 1) and takes
  // `reasoning_effort` instead. Older gpt-4 family accepts 0.4 and benefits
  // from the lower variance. Detect by model prefix so this keeps working as we
  // add new models without touching the call sites.
  //
  // reasoning_effort is 'minimal' on purpose. With 'low' we hit runs where
  // GPT-5 spent the ENTIRE max_completion_tokens budget on reasoning and
  // emitted zero output (finish=length, reasoning==completion==cap, rawLen=0)
  // — a hard failure that still bills the full budget. Periodisation is decided
  // deterministically in ./skeleton and volume/structure are enforced in
  // post-processing, so this call only fills in plausible sessions and needs
  // almost no reasoning. 'minimal' keeps the token budget for the JSON output
  // instead of letting reasoning run away.
  const reasoning = isReasoningModel(model)
  const params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
    model,
    max_completion_tokens: maxTokens,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  }
  if (reasoning) {
    // SDK 4.104 types cap reasoning_effort at 'high'. GPT-5 takes 'minimal';
    // gpt-6 rejects it and takes 'none' for the same "almost no reasoning".
    ;(params as unknown as Record<string, unknown>).reasoning_effort = model.startsWith('gpt-5') ? 'minimal' : 'none'
  } else {
    params.temperature = 0.4
  }
  const resp = await createChatWithRetry(openai, params, model)
  const usage: AiUsageInfo = resp.usage
    ? {
        promptTokens: resp.usage.prompt_tokens ?? null,
        completionTokens: resp.usage.completion_tokens ?? null,
        totalTokens: resp.usage.total_tokens ?? null,
      }
    : null
  const choice = resp.choices[0]
  const raw = choice?.message?.content ?? ''
  const finishReason = choice?.finish_reason ?? 'unknown'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const reasoningTokens = (resp.usage as any)?.completion_tokens_details?.reasoning_tokens ?? null
  try {
    return { json: JSON.parse(raw), raw, usage }
  } catch (err) {
    const head = raw.slice(0, 400)
    const tail = raw.length > 800 ? raw.slice(-200) : ''
    console.error(
      '[plan/generate] non-JSON response from %s (finish=%s, completion=%s, reasoning=%s, totalTokens=%s, rawLen=%d)\n--- head ---\n%s%s',
      model,
      finishReason,
      usage?.completionTokens ?? '?',
      reasoningTokens ?? '?',
      usage?.totalTokens ?? '?',
      raw.length,
      head,
      tail ? `\n--- tail ---\n${tail}` : '',
    )
    const hint =
      finishReason === 'length'
        ? 'response truncated — bump max_completion_tokens'
        : raw.length === 0
          ? 'empty response — reasoning likely consumed the whole budget'
          : 'malformed JSON'
    throw createError({
      statusCode: 502,
      statusMessage: `AI returned non-JSON content (${hint})`,
      data: {
        model,
        finishReason,
        completionTokens: usage?.completionTokens,
        reasoningTokens,
        rawLen: raw.length,
        parseError: err instanceof Error ? err.message : String(err),
      },
    })
  }
}
