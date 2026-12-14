import { and, asc, eq } from 'drizzle-orm'
import { z } from 'zod/v4'
import type OpenAI from 'openai'
import { useDb, schema } from '../../db/client'
import { isReasoningModel, useOpenAi } from './openai'
import { addDays, isoDate, parseISO } from './date'
import { createChatWithRetry, extensionCapMin, formatWeekBrief, loadContext } from './generator'
import type { OutlineSkeletonWeek } from './skeleton'
import {
  checkWeek,
  draftSessionsFrom,
  draftSummaryFrom,
  fillWeekSchema,
  fixedRuleInputs,
  problemList,
  saveDraft,
  toApiDraft,
  type FillWeek,
} from './weekCheck'
import { createCoachData } from '../coachTools/data'
import { assertAiAvailable } from '../consent/garminAi'
import { runTool } from '../coachTools/registry'
import { getWorkoutSettings } from '../workouts/settings'
import { mergePlanSessions } from '../../utils/plan-merge'
import { logAiUsage, type AiUsageInfo } from '../../utils/log-ai-usage'
import { fmtPaceSecs } from '~~/shared/workout/format'
import type { SportSettings, WorkoutSport } from '~~/shared/workout/types'
import { MAX_HARD_DAYS_PER_WEEK } from '~~/shared/planRules'
import { planGenerationInputSchema, PHASE_LABELS, type PlanGenerationInput, type PlanPhase, type PlanSessionAi } from '~~/shared/schemas/plan'
import type { ApiWeekDraft } from '~~/shared/schemas/weekDraft'

/**
 * Rolling plans: fill ONE week when it comes up, from the plan's outline plus
 * what actually happened (the coach tools: fitness, recent sessions,
 * wellness, last week's plan vs done, the notebook) and whatever the athlete
 * says about this week.
 *
 * The model returns every swim/bike/run as a WorkoutSpec, never workout text.
 * `checkWorkout` fixes what it can and the plan rules judge the week; if
 * anything is left, ONE more call gets the exact problems back. Whatever is
 * still wrong after that is saved on the draft for the athlete to see. The
 * result is a draft (plan_week_drafts); nothing reaches the plan until it is
 * accepted (./weekDraft).
 */

// gpt-5-mini was retired by OpenAI in Dec 2026 (the Dec 13 Sunday re-plan 404'd on it).
const MODEL = process.env.WEEK_FILL_MODEL?.trim() || 'gpt-6-luna'
// One week of fully structured sessions is ~5–9k output tokens; 'low'
// reasoning adds a few k. Generous cap, billed only for what's generated.
const MAX_TOKENS = 24_000

/** zod JSON Schema → OpenAI strict json_schema (no $schema header, `const` as a one-value enum). */
export function strictJsonSchema(s: z.ZodType): Record<string, unknown> {
  const walk = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(walk)
    if (!n || typeof n !== 'object') return n
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(n as Record<string, unknown>)) {
      if (k === '$schema') continue
      if (k === 'const') out.enum = [v]
      else out[k] = walk(v)
    }
    return out
  }
  return walk(z.toJSONSchema(s)) as Record<string, unknown>
}

const RESPONSE_FORMAT = {
  type: 'json_schema',
  json_schema: { name: 'training_week', strict: true, schema: strictJsonSchema(fillWeekSchema) },
} as const

/* ───────────────────────── prompt pieces ───────────────────────── */

const SYSTEM = `You are an experienced triathlon coach planning ONE training week for an athlete
you know well. Plan from the outline and from what the athlete actually did and how
they are recovering. Every swim, bike and run is a structured workout the athlete will
execute on a Garmin watch, so targets must be concrete. Answer with JSON only.`

function describeSettings(sport: WorkoutSport, s: SportSettings): string {
  const parts: string[] = []
  if (s.ftp) parts.push(`FTP ${s.ftp} W`)
  if (s.lthr) parts.push(`LTHR ${s.lthr} bpm`)
  if (s.maxHr) parts.push(`max HR ${s.maxHr}`)
  if (s.thresholdPace) {
    parts.push(sport === 'swim' ? `threshold pace ${fmtPaceSecs(100 / s.thresholdPace)}/100m` : `threshold pace ${fmtPaceSecs(1000 / s.thresholdPace)}/km`)
  }
  const zones = [s.powerZones?.length && 'power', s.hrZones?.length && 'HR', s.paceZones?.length && 'pace'].filter(Boolean)
  parts.push(zones.length ? `zones: ${zones.join(', ')}` : 'no zones')
  return `- ${sport}: ${parts.join(' · ')}`
}

async function toolBrief(userId: string, weekOf: string): Promise<string> {
  const data = await createCoachData(userId)
  const ctx = { data }
  const calls: Array<[string, string, Record<string, unknown>]> = [
    ['Fitness and weekly load', 'get_fitness', { weeks: 6 }],
    ['Sessions, last 14 days', 'get_activities', { days: 14 }],
    ['Wellness and readiness, last 14 days', 'get_wellness_trend', { days: 14 }],
    ['Last week: planned vs done', 'get_week_plan', { week_of: isoDate(addDays(parseISO(weekOf), -7)) }],
    ['Coach notebook', 'get_notes', {}],
  ]
  const results = await Promise.all(calls.map(([, name, args]) => runTool(name, args, ctx)))
  return calls
    .map(([title], i) => {
      const r = results[i]!
      return `### ${title}\n${r.ok ? JSON.stringify(r.output) : `(unavailable: ${r.error})`}`
    })
    .join('\n\n')
}

/** The outline week: from the generator's stored skeleton, else rebuilt from plan_weeks. */
function outlineWeek(
  meta: Record<string, unknown>,
  row: typeof schema.planWeeks.$inferSelect,
): OutlineSkeletonWeek {
  const stored = Array.isArray(meta.outline) ? (meta.outline as OutlineSkeletonWeek[]) : []
  const hit = stored.find((w) => w.weekNumber === row.weekNumber)
  if (hit) return hit
  return {
    weekNumber: row.weekNumber,
    phase: row.phase as PlanPhase,
    hoursTarget: (row.targetLoad ?? 0) / 60,
    isDeload: row.phase === 'recovery',
    isRaceWeek: row.phase === 'race',
    focus: row.focus ?? PHASE_LABELS[row.phase as PlanPhase],
    notes: row.notes,
    raceContext: { racesThisWeek: [], racesBefore: [], racesAhead: [] },
  }
}

function sanitizeNotes(text: string): string {
  return text.replace(/\n{3,}/g, '\n\n').replace(/^#{1,6}\s*/gm, '').slice(0, 2000)
}

/* ───────────────────────── OpenAI ───────────────────────── */

async function callModel(
  openai: OpenAI,
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
  userId: string,
): Promise<{ week: FillWeek; raw: string }> {
  const params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
    model: MODEL,
    max_completion_tokens: MAX_TOKENS,
    response_format: RESPONSE_FORMAT as unknown as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming['response_format'],
    messages,
  }
  // Planning a week is a real decision (load, recovery, stacking), so a little reasoning pays off.
  if (isReasoningModel(MODEL)) (params as unknown as Record<string, unknown>).reasoning_effort = 'low'
  const resp = await createChatWithRetry(openai, params, `week fill (${MODEL})`)
  const usage: AiUsageInfo = resp.usage
    ? { promptTokens: resp.usage.prompt_tokens ?? null, completionTokens: resp.usage.completion_tokens ?? null, totalTokens: resp.usage.total_tokens ?? null }
    : null
  logAiUsage(userId, 'week_fill', MODEL, usage)
  const raw = resp.choices[0]?.message?.content ?? ''
  const finish = resp.choices[0]?.finish_reason
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage: finish === 'length' ? 'The AI ran out of room writing the week. Try again.' : 'The AI returned an unreadable week. Try again.',
    })
  }
  const parsed = fillWeekSchema.safeParse(json)
  if (!parsed.success) {
    throw createError({ statusCode: 502, statusMessage: `The AI week didn't match the schema: ${z.prettifyError(parsed.error).slice(0, 300)}` })
  }
  return { week: parsed.data, raw }
}

/* ───────────────────────── entry point ───────────────────────── */

export type FillWeekArgs = {
  userId: string
  weekNumber: number
  /** What the athlete wants the fill to know about this week. */
  context?: string | null
}

export async function fillWeek({ userId, weekNumber, context }: FillWeekArgs): Promise<ApiWeekDraft> {
  await assertAiAvailable(userId)
  const db = useDb()
  const plan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
  })
  if (!plan) throw createError({ statusCode: 404, statusMessage: 'No active plan.' })
  const inputParsed = planGenerationInputSchema.safeParse(plan.generationInput)
  if (!inputParsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'This plan has no outline settings (races, hours, days), so weeks can\'t be filled.' })
  }
  const input: PlanGenerationInput = inputParsed.data
  const weekRow = await db.query.planWeeks.findFirst({
    where: and(eq(schema.planWeeks.planId, plan.id), eq(schema.planWeeks.weekNumber, weekNumber)),
  })
  if (!weekRow) throw createError({ statusCode: 404, statusMessage: `Week ${weekNumber} is not in the plan outline.` })

  const meta = plan.generationMeta ?? {}
  const outline = outlineWeek(meta, weekRow)
  const weekOf = isoDate(addDays(parseISO(plan.startDate), (weekNumber - 1) * 7))
  const weekEnd = isoDate(addDays(parseISO(weekOf), 6))
  const targetMinutes = weekRow.targetLoad ?? Math.round(outline.hoursTarget * 60)
  const fixed = (Array.isArray(meta.pendingTests) ? (meta.pendingTests as PlanSessionAi[]) : []).filter(
    (t) => t.weekNumber === weekNumber,
  )

  const [{ ctx }, tools, settings, existingRows, overrides, moves] = await Promise.all([
    loadContext(userId, input),
    toolBrief(userId, weekOf),
    getWorkoutSettings(userId),
    db.query.planSessions.findMany({
      where: and(eq(schema.planSessions.planId, plan.id), eq(schema.planSessions.weekNumber, weekNumber)),
      orderBy: [asc(schema.planSessions.dayOfWeek)],
    }),
    db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, plan.id) }),
    db.query.sessionScheduleOverrides.findMany({ where: eq(schema.sessionScheduleOverrides.planId, plan.id) }),
  ])
  const existing = mergePlanSessions(existingRows, overrides, moves)

  const longRide = extensionCapMin('bike', weekNumber, ctx.history)
  const longRun = extensionCapMin('run', weekNumber, ctx.history)
  const userPrompt = [
    ctx.prompt,
    '',
    `# Week to plan: week ${weekNumber} of ${plan.weeksCount}, ${weekOf} (Mon) to ${weekEnd} (Sun)`,
    formatWeekBrief(outline),
    `- Volume: ${targetMinutes} min total (stay within ${Math.round(targetMinutes * 0.9)}–${Math.round(targetMinutes * 1.1)}).`,
    `- Longest sessions allowed this week: ride ${longRide} min, run ${longRun} min.`,
    `- Training days: ${input.availableDays.join(', ')}. Long ride ${input.preferredLongRideDay}, long run ${input.preferredLongRunDay}, rest ${input.preferredRestDay}.`,
    '',
    ...(fixed.length
      ? [
          '## Fixed sessions (already placed; plan around them, do NOT output them)',
          ...fixed.map((t) => `- day ${t.dayOfWeek}: ${t.title} (${t.durationMin ?? 0} min, ${t.type}). Easy the day before and after.`),
          '',
        ]
      : []),
    ...(context?.trim()
      ? ['## The athlete about this week (follow it; it overrides the outline)', `<athlete_notes>\n${sanitizeNotes(context.trim())}\n</athlete_notes>`, '']
      : []),
    ...(existing.length
      ? [
          '## Currently planned for this week (will be replaced by your week)',
          ...existing.map((s) => `- ${s.scheduledDate}: ${s.type} ${s.durationMin ?? '?'}' ${s.title}`),
          '',
        ]
      : []),
    '# Recent data (from the coach tools; JSON)',
    tools,
    '',
    '# How targets reach the watch',
    'Targets are resolved by intervals.icu with these settings, not the app zones above:',
    ...(['bike', 'run', 'swim'] as const).map((s) => describeSettings(s, settings.settings[s])),
    '- Bike: pct_ftp (or watts). Cadence optional.',
    '- Run: easy continuous running by hr_zone (Z1–Z2); reps and intervals by pct_threshold_pace or pace (seconds per km). Track reps by metres.',
    '- Recoveries between reps: run = pace_zone 1–2 for a jog (only too fast is off target), or a set pace (seconds per km) when the recovery is a float that is part of the work; bike = 45–55% FTP; rest = true for standing rest. Heart rate lags short efforts and stays high after a rep, so never put an HR target on a step under 5 min.',
    '- Swim: steps in metres (multiples of 25) with pace (seconds per 100 m) or pct_threshold_pace. Rests are timed steps with rest = true. No HR targets.',
    '- Strength: workout = null; put the exercises in the description.',
    '- Put the work in `main`; warmup and cooldown in their own arrays. Use repeats for intervals (work step, then recovery step).',
    '',
    '# Rules',
    `- At most ${MAX_HARD_DAYS_PER_WEEK} hard days; never hard sessions on consecutive days or two hard sessions on one day.`,
    '- Roughly 2–3 swims, 2–3 rides, 3–4 runs, 0–2 strength, unless the athlete notes or the phase say otherwise. Doubles (am + pm) are normal.',
    '- A brick is a bike session then a run session on the same day, both titled "Brick …".',
    '- No rest sessions: a day without sessions is a rest day.',
    '- `minutes` must match the workout. The workout is checked automatically; keep it simple and executable.',
  ].join('\n')

  const openai = useOpenAi()
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: userPrompt },
  ]
  let { week, raw } = await callModel(openai, messages, userId)
  let checked = checkWeek(week, weekOf, targetMinutes, settings, fixedRuleInputs(fixed, weekOf))
  let retried = false
  const problems = problemList(checked)
  if (problems.length) {
    retried = true
    messages.push(
      { role: 'assistant', content: raw },
      {
        role: 'user',
        content: [
          'The automatic check found these problems. Fix them and return the FULL week again.',
          'Keep sessions that have no problems as they are.',
          ...problems.slice(0, 40),
        ].join('\n'),
      },
    )
    ;({ week, raw } = await callModel(openai, messages, userId))
    checked = checkWeek(week, weekOf, targetMinutes, settings, fixedRuleInputs(fixed, weekOf))
  }

  const row = await saveDraft({
    userId,
    planId: plan.id,
    weekNumber,
    source: 'app',
    context: context?.trim() || null,
    rationale: week.rationale,
    sessions: draftSessionsFrom(checked, weekOf, fixed),
    summary: draftSummaryFrom(checked, weekOf, targetMinutes, retried, 'week'),
    model: MODEL,
  })
  return toApiDraft(row)
}

