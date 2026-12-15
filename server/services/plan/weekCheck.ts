import { and, eq } from 'drizzle-orm'
import { z } from 'zod/v4'
import { useDb, schema } from '../../db/client'
import { addDays, isoDate, parseISO } from './date'
import { evaluateWeek, type WeekRuleInput } from './weekRules'
import type { WorkoutSettingsResult } from '../workouts/settings'
import { checkWorkout, type CheckResult, type WorkoutIntent } from '~~/shared/workout/check'
import { workoutSpecSchema } from '~~/shared/workout/spec'
import { alignTitleReps } from '~~/shared/workout/titleSets'
import type { WorkoutSport } from '~~/shared/workout/types'
import type { PlanSessionAi } from '~~/shared/schemas/plan'
import type { ApiWeekDraft, WeekDraftSession, WeekDraftSummary } from '~~/shared/schemas/weekDraft'

/**
 * The part of week drafting that doesn't involve the model: the week schema,
 * checking a proposed week (every workout through `checkWorkout`, the whole
 * week through the plan rules and the outline volume), turning it into draft
 * sessions, and saving drafts. Shared by the in-app fill (./weekFill) and the
 * coach draft tools (coachTools/tools/workouts.ts).
 */

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const SPORTS = new Set(['swim', 'bike', 'run'])

export const fillSessionSchema = z.strictObject({
  day: z.number().describe('ISO weekday: 1 = Monday … 7 = Sunday.'),
  slot: z.enum(['am', 'pm']),
  type: z.enum(['swim', 'bike', 'run', 'strength']),
  title: z.string().describe('Short, with the key set, e.g. "Track 6×800 @ 3:50/km" or "Long ride Z2".'),
  description: z.string().nullable().describe('One or two sentences: purpose and how it should feel.'),
  minutes: z.number().describe('Planned length in minutes.'),
  intent: z.enum(['recovery', 'easy', 'moderate', 'hard']),
  workout: workoutSpecSchema.nullable().describe('Required for swim / bike / run. Null for strength.'),
})

export const fillWeekSchema = z.strictObject({
  rationale: z.string().describe('2–4 sentences: how this week fits the outline, recent load and the athlete notes.'),
  sessions: z.array(fillSessionSchema),
})

export type FillWeek = z.infer<typeof fillWeekSchema>
/* ───────────────────────── checking ───────────────────────── */

export type Checked = {
  /** `index` is the position in the model's own array, for the retry message. */
  sessions: Array<FillWeek['sessions'][number] & { index: number; check: CheckResult | null; problems: string[] }>
  weekProblems: string[]
  rules: ReturnType<typeof evaluateWeek>
}

export function checkWeek(
  week: FillWeek,
  weekOf: string,
  targetMinutes: number | null,
  settings: WorkoutSettingsResult,
  /** Other sessions in the week (fixed tests, untouched plan sessions), for the plan rules. */
  others: WeekRuleInput[],
): Checked {
  // The model sometimes writes a rest day as a 0-minute session; rest days are empty days.
  const real = week.sessions.filter((s) => s.workout || s.minutes > 5)
  const sessions = real.map((s) => {
    const problems: string[] = []
    if (!Number.isInteger(s.day) || s.day < 1 || s.day > 7) problems.push(`day ${s.day} is not 1–7`)
    let check: CheckResult | null = null
    if (SPORTS.has(s.type)) {
      if (!s.workout) problems.push('needs a workout')
      else {
        const sport = s.type as WorkoutSport
        check = checkWorkout(s.workout, {
          sport,
          settings: settings.settings[sport],
          zoneCounts: settings.zoneCounts[sport],
          measure: settings.measure?.[sport] ?? null,
          targetSeconds: Math.round(s.minutes * 60),
          intent: s.intent,
        })
        problems.push(...check.problems.map((p) => `${p.path}: ${p.message}`))
        // The workout is what reaches the watch: a title that names another rep count follows it.
        const titleFix = alignTitleReps(s.title, s.description, check.spec, sport)
        if (titleFix) {
          check.fixes.push({ path: 'title', message: titleFix.message })
          return { ...s, title: titleFix.title, description: titleFix.description, index: week.sessions.indexOf(s), check, problems }
        }
      }
    }
    return { ...s, index: week.sessions.indexOf(s), check, problems }
  })

  const ruleInput = [
    ...sessions.map((s) => ({
      date: isoDate(addDays(parseISO(weekOf), Math.min(7, Math.max(1, Math.round(s.day))) - 1)),
      type: s.type,
      title: s.title,
      durationMin: s.check ? Math.round(s.check.summary.seconds / 60) : Math.round(s.minutes),
      intensity: measuredIntensity(s.intent, s.check),
    })),
    ...others,
  ]
  const rules = evaluateWeek(weekOf, ruleInput, { labelOnly: true })
  const weekProblems = rules.issues.filter((i) => i.severity === 'hard').map((i) => i.message)
  if (targetMinutes) {
    const lo = Math.round(targetMinutes * 0.9)
    const hi = Math.round(targetMinutes * 1.1)
    if (rules.minutes < lo || rules.minutes > hi) {
      weekProblems.push(`The week is ${rules.minutes} min; the outline asks for ${lo}–${hi} min.`)
    }
  }
  return { sessions, weekProblems, rules }
}

/** Pre-placed tests as plan-rule input: always hard. */
export function fixedRuleInputs(fixed: PlanSessionAi[], weekOf: string): WeekRuleInput[] {
  return fixed.map((t) => ({
    date: isoDate(addDays(parseISO(weekOf), t.dayOfWeek - 1)),
    type: t.type,
    title: t.title,
    durationMin: t.durationMin ?? 0,
    intensity: 'hard' as const,
  }))
}

/**
 * A session is hard when its workout holds ≥ 5 min at or above threshold, not
 * when its title says "VO2". Without a workout (strength) the label stands.
 */
export function measuredIntensity(intent: WorkoutIntent, check: CheckResult | null): WorkoutIntent {
  if (!check) return intent
  if (check.summary.hardSeconds >= 300) return 'hard'
  return intent === 'hard' ? 'moderate' : intent
}

export function problemList(c: Checked): string[] {
  const out: string[] = c.weekProblems.map((p) => `- week: ${p}`)
  c.sessions.forEach((s) => {
    for (const p of s.problems) out.push(`- sessions[${s.index}] (day ${s.day} ${s.slot} ${s.type} "${s.title}"): ${p}`)
  })
  return out
}

/* ───────────────────────── drafts ───────────────────────── */

/** Checked sessions (+ the week's fixed tests) → draft sessions with stable keys like "tue_pm_run". */
export function draftSessionsFrom(checked: Checked, weekOf: string, fixed: PlanSessionAi[]): WeekDraftSession[] {
  const used = new Set<string>()
  const keyFor = (day: number, slot: string, type: string) => {
    const base = `${DAY_KEYS[day - 1]}_${slot}_${type}`
    let k = base
    for (let n = 2; used.has(k); n++) k = `${base}_${n}`
    used.add(k)
    return k
  }
  return [
    ...checked.sessions.map((s): WeekDraftSession => {
      const day = Math.min(7, Math.max(1, Math.round(s.day)))
      return {
        sessionKey: keyFor(day, s.slot, s.type),
        replacesKey: null,
        dayOfWeek: day,
        date: isoDate(addDays(parseISO(weekOf), day - 1)),
        slot: s.slot,
        type: s.type,
        title: s.title.slice(0, 160),
        description: s.description?.slice(0, 1200) ?? null,
        durationMin: s.check ? Math.round(s.check.summary.seconds / 60) : Math.max(0, Math.round(s.minutes)),
        // What the workout actually is, so the chip and the hard-day count agree.
        intent: measuredIntensity(s.intent, s.check),
        spec: s.check?.spec ?? null,
        workoutText: s.check?.text || null,
        target: null,
        fixes: s.check?.fixes ?? [],
        problems: s.problems.map((p) => ({ path: 'session', message: p })),
        workoutSummary: s.check?.summary ?? null,
      }
    }),
    ...fixed.map((t): WeekDraftSession => ({
      sessionKey: keyFor(t.dayOfWeek, 'am', t.sessionKey.replace(/[^a-z0-9]+/g, '_').slice(0, 30) || 'test'),
      replacesKey: null,
      dayOfWeek: t.dayOfWeek,
      date: isoDate(addDays(parseISO(weekOf), t.dayOfWeek - 1)),
      slot: 'am',
      type: t.type,
      title: t.title,
      description: t.description ?? null,
      durationMin: t.durationMin ?? 0,
      intent: 'hard',
      spec: null,
      workoutText: null,
      target: t.target ?? null,
      fixes: [],
      problems: [],
      workoutSummary: null,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot))
}

export function draftSummaryFrom(
  checked: Checked,
  weekOf: string,
  targetMinutes: number | null,
  retried: boolean,
  kind: WeekDraftSummary['kind'],
): WeekDraftSummary {
  return {
    kind,
    weekOf,
    targetMinutes,
    minutes: checked.rules.minutes,
    estLoad: checked.rules.estLoad,
    hardDays: checked.rules.hardDays,
    byDay: checked.rules.byDay,
    issues: [
      ...checked.rules.issues,
      ...checked.weekProblems.filter((p) => !checked.rules.issues.some((i) => i.message === p)).map((message) => ({ severity: 'soft' as const, message })),
    ],
    retried,
  }
}

/**
 * Save a draft. A week draft retires every open draft for that week; a
 * session change retires earlier open changes to the same session only.
 */
export async function saveDraft(d: {
  userId: string
  planId: number
  weekNumber: number
  source: 'app' | 'coach'
  context: string | null
  rationale: string | null
  sessions: WeekDraftSession[]
  summary: WeekDraftSummary
  model: string | null
}): Promise<typeof schema.planWeekDrafts.$inferSelect> {
  const db = useDb()
  const [row] = await db.transaction(async (tx) => {
    const open = await tx.query.planWeekDrafts.findMany({
      where: and(
        eq(schema.planWeekDrafts.planId, d.planId),
        eq(schema.planWeekDrafts.weekNumber, d.weekNumber),
        eq(schema.planWeekDrafts.status, 'draft'),
      ),
    })
    const replaces = new Set(d.sessions.map((s) => s.replacesKey).filter(Boolean))
    const retire = open.filter((o) => {
      if (d.summary.kind === 'week') return true
      const sum = o.summary as unknown as WeekDraftSummary
      const ss = o.sessions as unknown as WeekDraftSession[]
      return sum.kind === 'edit' && ss.some((s) => s.replacesKey && replaces.has(s.replacesKey))
    })
    for (const o of retire) {
      await tx.update(schema.planWeekDrafts).set({ status: 'discarded' }).where(eq(schema.planWeekDrafts.id, o.id))
    }
    return tx
      .insert(schema.planWeekDrafts)
      .values({
        userId: d.userId,
        planId: d.planId,
        weekNumber: d.weekNumber,
        source: d.source,
        context: d.context,
        rationale: d.rationale,
        sessions: d.sessions as unknown as Record<string, unknown>[],
        summary: d.summary as unknown as Record<string, unknown>,
        model: d.model,
      })
      .returning()
  })
  return row!
}

export function toApiDraft(row: typeof schema.planWeekDrafts.$inferSelect): ApiWeekDraft {
  return {
    id: row.id,
    planId: row.planId,
    weekNumber: row.weekNumber,
    status: row.status,
    source: row.source,
    context: row.context,
    rationale: row.rationale,
    sessions: row.sessions as unknown as WeekDraftSession[],
    summary: row.summary as unknown as WeekDraftSummary,
    createdAt: row.createdAt.toISOString(),
  }
}
