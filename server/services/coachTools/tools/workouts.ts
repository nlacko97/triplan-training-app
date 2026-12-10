import { z } from 'zod/v4'
import { defineTool, type CoachData, type DraftWeekContext } from '../types'
import { isoDate } from '../inputs'
import { addDays, compact, weekday } from '../format'
import {
  checkWeek,
  draftSessionsFrom,
  draftSummaryFrom,
  fillSessionSchema,
  fixedRuleInputs,
  measuredIntensity,
  problemList,
  type FillWeek,
} from '../../plan/weekCheck'
import type { WeekRuleInput } from '../../plan/weekRules'
import { checkWorkout, type CheckResult, type WorkoutIntent } from '~~/shared/workout/check'
import { docToSpec, workoutSpecInputSchema } from '~~/shared/workout/spec'
import { parseWorkout } from '~~/shared/workout/parse'
import { HIGH_INTENSITY_REGEX } from '~~/shared/planRules'
import type { PlanSessionType } from '~~/shared/schemas/plan'
import type { WorkoutSport } from '~~/shared/workout/types'

/**
 * Structured workouts for a coach model (MCP / in-app agent). The model never
 * writes intervals.icu text: it fills a WorkoutSpec, `check_workout` fixes and
 * reports, and the draft tools save a week or a session change that the
 * athlete accepts in the app (Plan page), where it can also be pushed to
 * Garmin.
 */

const SPORTS = ['swim', 'bike', 'run'] as const

const SPEC_HELP =
  'workout is a WorkoutSpec: warmup / main / cooldown; main holds steps and repeats ({kind:"repeat", reps, steps}). ' +
  'Each step: exactly one of seconds / metres, one target (bike: pct_ftp, watts; run: hr_zone for easy continuous running, pct_threshold_pace or ' +
  'pace in s/km for reps and quality; swim: metres with pace in s/100m or pct_threshold_pace, rests as timed steps with rest=true, no HR). ' +
  'Recoveries between reps: run = pace_zone 1–2 for a jog, or a set pace for a float that is part of the work; bike = 45–55% FTP. HR lags short efforts, so no HR target on steps under 5 min. ' +
  'Omitted step fields default to null / false.'

function summaryOf(r: CheckResult) {
  return {
    minutes: Math.round(r.summary.seconds / 60),
    km: r.summary.metres ? Math.round(r.summary.metres / 100) / 10 : null,
    load: r.summary.load,
    hard_min: Math.round(r.summary.hardSeconds / 60),
  }
}

async function check(data: CoachData, sport: WorkoutSport, workout: unknown, minutes?: number, intent?: WorkoutIntent) {
  const settings = await data.getWorkoutSettings()
  return checkWorkout(workout, {
    sport,
    settings: settings.settings[sport],
    zoneCounts: settings.zoneCounts[sport],
    measure: settings.measure?.[sport] ?? null,
    targetSeconds: minutes ? Math.round(minutes * 60) : null,
    intent: intent ?? null,
  })
}

export const checkWorkoutTool = defineTool({
  name: 'check_workout',
  kind: 'read',
  description:
    'Check a structured workout before proposing it: returns the exact intervals.icu text that would reach the watch, what was ' +
    'fixed automatically (rounding, clamped targets, swim rests, warmup/cooldown, fitting the length) and the problems left for ' +
    'you to fix (wrong target for the sport, missing athlete threshold, hard work in an easy session, length that does not fit). ' +
    'Pass either `workout` (a WorkoutSpec) or `text` (existing intervals.icu text, e.g. to read a planned workout as a spec). ' +
    SPEC_HELP,
  input: z.object({
    sport: z.enum(SPORTS),
    workout: workoutSpecInputSchema.optional(),
    text: z.string().max(6000).optional().describe('intervals.icu workout text instead of `workout`.'),
    minutes: z.number().min(5).max(600).optional().describe('Session length to fit.'),
    intent: z.enum(['recovery', 'easy', 'moderate', 'hard']).optional(),
  }),
  async handler(input, { data }) {
    let spec: unknown = input.workout
    let lost: string[] = []
    if (!spec) {
      if (!input.text) return { error: 'Pass `workout` or `text`.' }
      const converted = docToSpec(parseWorkout(input.text, { sport: input.sport }).doc, input.sport)
      spec = converted.spec
      lost = converted.lost
    }
    const r = await check(data, input.sport, spec, input.minutes, input.intent)
    return compact({
      ok: r.ok,
      text: r.text,
      summary: summaryOf(r),
      fixes: r.fixes.map((f) => `${f.path}: ${f.message}`),
      problems: r.problems.map((p) => `${p.path}: ${p.message}`),
      lost_from_text: lost.length ? lost : null,
      spec: input.text ? r.spec : null,
    })
  },
})

export const getPlannedWorkout = defineTool({
  name: 'get_planned_workout',
  kind: 'read',
  description:
    'The planned sessions on one day of the app plan, with their session `key` (needed by draft_session_edit), the full ' +
    'intervals.icu workout text and the same workout as a WorkoutSpec you can edit.',
  input: z.object({ date: isoDate.describe('The day (YYYY-MM-DD).') }),
  async handler(input, { data }) {
    const plan = await data.getPlanWindow(input.date, input.date)
    if (!plan) return { error: 'No active app plan covers this day.' }
    return compact({
      date: input.date,
      sessions: plan.sessions.map((s) => {
        const sport = (SPORTS as readonly string[]).includes(s.type) ? (s.type as WorkoutSport) : null
        const conv = sport && s.workoutText ? docToSpec(parseWorkout(s.workoutText, { sport }).doc, sport) : null
        return {
          key: s.sessionKey,
          type: s.type,
          title: s.title,
          min: s.durationMin,
          description: s.description,
          text: s.workoutText,
          spec: conv?.spec ?? null,
          lost: conv?.lost.length ? conv.lost : null,
        }
      }),
    })
  },
})

const draftSessionInput = fillSessionSchema.omit({ day: true }).extend({
  date: isoDate,
  workout: workoutSpecInputSchema.nullable().describe('Required for swim / bike / run; null for strength. ' + SPEC_HELP),
})

/** Plan-rule input for a session already in the plan, judged from its workout when it has one. */
async function ruleInputFor(
  s: DraftWeekContext['existing'][number],
  data: CoachData,
): Promise<WeekRuleInput> {
  const base = { date: s.date, type: s.type as PlanSessionType, title: s.title, durationMin: s.durationMin ?? 0 }
  if (s.type === 'test') return { ...base, intensity: 'hard' }
  if (s.workoutText && (SPORTS as readonly string[]).includes(s.type)) {
    const sport = s.type as WorkoutSport
    const r = await check(data, sport, docToSpec(parseWorkout(s.workoutText, { sport }).doc, sport).spec)
    return { ...base, intensity: measuredIntensity('easy', r) }
  }
  return { ...base, intensity: HIGH_INTENSITY_REGEX.test(s.title) ? 'hard' : 'easy' }
}

const dayOf = (date: string, weekOf: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${weekOf}T00:00:00Z`)) / 86_400_000) + 1

function draftResult(draftId: number, ctx: DraftWeekContext, checked: ReturnType<typeof checkWeek>, kind: 'week' | 'edit') {
  return compact({
    status: 'saved_as_draft',
    draft_id: draftId,
    week: ctx.weekNumber,
    week_of: ctx.weekOf,
    summary: {
      minutes: checked.rules.minutes,
      target_minutes: kind === 'week' ? ctx.targetMinutes : null,
      est_load: checked.rules.estLoad,
      hard_days: checked.rules.hardDays,
      by_day: checked.rules.byDay,
    },
    problems: problemList(checked),
    sessions: checked.sessions.map((s) => ({
      day: `${weekday(addDays(ctx.weekOf, s.day - 1))} ${s.slot}`,
      title: s.title,
      min: s.check ? Math.round(s.check.summary.seconds / 60) : s.minutes,
      fixed: s.check?.fixes.map((f) => f.message) ?? [],
    })),
    instructions:
      'Nothing is in the plan yet. If there are problems, fix them and call this tool again (it replaces this draft). ' +
      `Then tell the athlete to review it in the app: Plan → week ${ctx.weekNumber}, where they accept it and can push it to Garmin.`,
  })
}

export const draftWeek = defineTool({
  name: 'draft_week',
  kind: 'draft',
  description:
    'Save a full training week (Mon–Sun) as a draft the athlete accepts in the app. Every swim / bike / run needs a structured ' +
    'workout; each is checked (see check_workout) and the week is judged by the plan rules (hard days, stacking) and the plan ' +
    'outline volume. Accepting replaces the week in the plan. Read get_week_plan, get_notes and the recent sessions first. ' +
    'A brick is a bike then a run on the same day. Days without sessions are rest days.',
  input: z.object({
    week_of: isoDate.describe('Any day of the week.'),
    sessions: z.array(draftSessionInput).min(1).max(21),
    rationale: z.string().max(1500).describe('Why the week looks like this, for the athlete.'),
    athlete_notes: z.string().max(4000).optional().describe('What the athlete said about this week, verbatim.'),
  }),
  async handler(input, { data, drafts }) {
    if (!drafts) return { error: 'Drafts are not available in this context.' }
    const ctx = await drafts.weekContext(input.week_of)
    if ('error' in ctx) return ctx
    const outside = input.sessions.filter((s) => dayOf(s.date, ctx.weekOf) < 1 || dayOf(s.date, ctx.weekOf) > 7)
    if (outside.length) return { error: `Sessions outside ${ctx.weekOf}..${addDays(ctx.weekOf, 6)}: ${outside.map((s) => s.date).join(', ')}` }

    const week: FillWeek = {
      rationale: input.rationale,
      sessions: input.sessions.map(({ date, ...s }) => ({ ...s, day: dayOf(date, ctx.weekOf) })),
    }
    const settings = await data.getWorkoutSettings()
    const checked = checkWeek(week, ctx.weekOf, ctx.targetMinutes, settings, fixedRuleInputs(ctx.fixed, ctx.weekOf))
    const saved = await drafts.save({
      planId: ctx.planId,
      weekNumber: ctx.weekNumber,
      rationale: input.rationale,
      context: input.athlete_notes ?? null,
      sessions: draftSessionsFrom(checked, ctx.weekOf, ctx.fixed),
      summary: draftSummaryFrom(checked, ctx.weekOf, ctx.targetMinutes, false, 'week'),
    })
    return draftResult(saved.id, ctx, checked, 'week')
  },
})

export const draftSessionEdit = defineTool({
  name: 'draft_session_edit',
  kind: 'draft',
  description:
    'Propose a change to ONE planned session (new workout, length, intensity, or another day in the same week). Find its `key` ' +
    'with get_planned_workout, which also gives the current workout as a spec to edit. The change is checked like draft_week ' +
    "(against the rest of that week's plan) and saved as a draft the athlete accepts in the app; the session keeps its identity, " +
    'so pushing it again updates the same workout on Garmin.',
  input: z.object({
    key: z.string().min(1).describe('Session key from get_planned_workout.'),
    date: isoDate.describe('The session date after the change (same week).'),
    session: draftSessionInput.omit({ date: true }),
    reason: z.string().max(800).describe('Why, for the athlete.'),
  }),
  async handler(input, { data, drafts }) {
    if (!drafts) return { error: 'Drafts are not available in this context.' }
    const ctx = await drafts.weekContext(input.date)
    if ('error' in ctx) return ctx
    const current = ctx.existing.find((s) => s.sessionKey === input.key)
    if (!current) {
      return { error: `No session "${input.key}" in week ${ctx.weekNumber}. Keys: ${ctx.existing.map((s) => `${s.sessionKey} (${s.date} ${s.title})`).join(', ')}` }
    }
    const week: FillWeek = { rationale: input.reason, sessions: [{ ...input.session, day: dayOf(input.date, ctx.weekOf) }] }
    const others = await Promise.all(ctx.existing.filter((s) => s.sessionKey !== input.key).map((s) => ruleInputFor(s, data)))
    const settings = await data.getWorkoutSettings()
    const checked = checkWeek(week, ctx.weekOf, null, settings, others)
    if (!checked.sessions.length) return { error: 'A session needs minutes or a workout.' }
    const sessions = draftSessionsFrom(checked, ctx.weekOf, []).map((s) => ({ ...s, sessionKey: input.key, replacesKey: input.key }))
    const saved = await drafts.save({
      planId: ctx.planId,
      weekNumber: ctx.weekNumber,
      rationale: `${current.title} → ${input.session.title}. ${input.reason}`,
      context: null,
      sessions,
      summary: draftSummaryFrom(checked, ctx.weekOf, null, false, 'edit'),
    })
    return draftResult(saved.id, ctx, checked, 'edit')
  },
})
