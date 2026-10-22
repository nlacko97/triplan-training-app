import { z } from 'zod/v4'
import { defineTool } from '../types'
import { isoDate } from '../inputs'
import { addDays, compact, mondayOf, pacePer100, pacePerKm, round, weekday } from '../format'
import { NOTE_KINDS } from '~~/shared/schemas/notes'
import {
  classifyIntensity,
  detectStacking,
  durationCapViolation,
  MAX_HARD_DAYS_PER_WEEK,
  MAX_SESSIONS_PER_DAY,
  sessionLoad,
  type RuleSession,
} from '~~/shared/planRules'
import { isWorseDirection, materialDelta, type ThresholdMetric } from '../../thresholds/math'

/**
 * Write tools. None of them writes anything: each validates the model's
 * suggestion, adds the context the athlete needs to decide (current value,
 * rule violations), and returns a `proposal` the UI shows with Accept /
 * Reject. Accepting posts it to /api/coach/proposals/apply (apply.ts).
 */

export const noteProposalSchema = z.object({
  type: z.literal('note'),
  kind: z.enum(NOTE_KINDS),
  title: z.string().trim().min(1).max(160),
  body: z.string().max(8000),
  // Defaults: tool outputs go through `compact`, which drops nulls.
  effectiveDate: isoDate.nullable().default(null),
  expiresAt: isoDate.nullable().default(null),
  replacesNoteId: z.number().int().positive().nullable().default(null),
})

export const THRESHOLD_METRICS = ['ftp', 'css', 'run_threshold_pace', 'lthr'] as const satisfies readonly ThresholdMetric[]

export const thresholdProposalSchema = z.object({
  type: z.literal('threshold'),
  metric: z.enum(THRESHOLD_METRICS),
  value: z.number().positive(),
  evidence: z.string().max(1000),
})

const PLAN_TYPES = ['swim', 'bike', 'run', 'strength', 'brick', 'rest', 'test'] as const

export const weekSessionSchema = z.object({
  date: isoDate,
  type: z.enum(PLAN_TYPES),
  title: z.string().min(2).max(120),
  durationMin: z.number().int().min(0).max(480),
  intensity: z.enum(['rest', 'easy', 'moderate', 'hard']).describe('hard = threshold, VO2, race pace, track reps; moderate = tempo-ish, sweet spot'),
  description: z.string().max(600).optional(),
  workoutText: z.string().max(1500).optional().describe('intervals.icu workout text, when the session is structured'),
})

export const weekProposalSchema = z.object({
  type: z.literal('week'),
  weekOf: isoDate,
  sessions: z.array(weekSessionSchema).max(21),
  rationale: z.string().max(1500),
})

export const proposalSchema = z.discriminatedUnion('type', [noteProposalSchema, thresholdProposalSchema, weekProposalSchema])
export type Proposal = z.infer<typeof proposalSchema>

const UNITS: Record<ThresholdMetric, { unit: string; fmt: (v: number) => string | null; min: number; max: number }> = {
  ftp: { unit: 'W', fmt: (v) => `${Math.round(v)} W`, min: 50, max: 600 },
  css: { unit: 's/100m', fmt: pacePer100, min: 60, max: 240 },
  run_threshold_pace: { unit: 's/km', fmt: pacePerKm, min: 180, max: 900 },
  lthr: { unit: 'bpm', fmt: (v) => `${Math.round(v)} bpm`, min: 100, max: 220 },
}

const INTENSITY_WORD = { rest: '', easy: '', moderate: 'steady', hard: 'hard' } as const

const pending = (summary: string) => ({
  status: 'pending_confirmation' as const,
  instructions: `Nothing was saved. Show the athlete this proposal (${summary}); it is applied only if they accept it in the app.`,
})

export const proposeNote = defineTool({
  name: 'propose_note',
  kind: 'propose',
  description:
    "Propose adding a fact to the athlete's notebook: a test result, a calibration, an injury, a preference, a constraint, " +
    "an agreed week plan, an external coach's programme or a goal. Use it when the athlete tells you something a future coach " +
    'must know, or when you agree a plan. Set `replaces_note_id` to supersede an older note (it gets archived). ' +
    'Nothing is saved until the athlete accepts.',
  input: z.object({
    kind: z.enum(NOTE_KINDS),
    title: z.string().min(1).max(160).describe('One line, specific: "CSS test 2026-09-29: 1:52/100m".'),
    body: z.string().max(4000).describe('The facts, numbers and the decision. Plain text or short markdown.'),
    effective_date: isoDate.optional().describe('When it became true (test day, injury onset, plan week start).'),
    expires_at: isoDate.optional().describe('When it stops being relevant (end of a week plan, expected recovery).'),
    replaces_note_id: z.number().int().positive().optional(),
  }),
  async handler(input, { data }) {
    let replaces: { id: number; title: string } | null = null
    if (input.replaces_note_id) {
      const notes = await data.listNotes({ includeArchived: false })
      const old = notes.find((n) => n.id === input.replaces_note_id)
      if (!old) return { error: `Note ${input.replaces_note_id} not found among this athlete's active notes.` }
      replaces = { id: old.id, title: old.title }
    }
    const proposal: Proposal = {
      type: 'note',
      kind: input.kind,
      title: input.title.trim(),
      body: input.body,
      effectiveDate: input.effective_date ?? null,
      expiresAt: input.expires_at ?? null,
      replacesNoteId: replaces?.id ?? null,
    }
    return compact({ proposal, replaces, ...pending(`note "${proposal.title}"`) })
  },
})

export const proposeThresholdUpdate = defineTool({
  name: 'propose_threshold_update',
  kind: 'propose',
  description:
    'Propose changing a stored threshold: ftp (W), css (seconds per 100 m), run_threshold_pace (seconds per km) or lthr (bpm, ' +
    'the top of HR zone 4; zones are rescaled). Give the evidence (test, activity ids, method). The response shows the current ' +
    'value and flags small or backwards changes. Nothing changes until the athlete accepts; zones are then recomputed.',
  input: z.object({
    metric: z.enum(THRESHOLD_METRICS),
    value: z.number().positive().describe('New value in the metric unit: W, s/100m, s/km or bpm.'),
    evidence: z.string().min(10).max(1000).describe('Why: the test or sessions, numbers, method.'),
  }),
  async handler(input, { data }) {
    const u = UNITS[input.metric]
    if (input.value < u.min || input.value > u.max) {
      return { error: `${input.metric} ${input.value} ${u.unit} is outside the plausible range ${u.min}-${u.max} ${u.unit}.` }
    }
    const m = await data.getMetrics()
    const current =
      input.metric === 'ftp'
        ? (m.ftpWatts ?? null)
        : input.metric === 'css'
          ? (m.cssSecondsPer100m ?? null)
          : input.metric === 'run_threshold_pace'
            ? (m.thresholdPacePerKmSeconds ?? null)
            : (m.hrZone4Bpm ?? m.hrZones?.[3]?.high ?? null)
    const value = Math.round(input.value)
    const flags = [
      current !== null && !materialDelta(input.metric, current, value) ? 'small change: within the noise of one test' : null,
      isWorseDirection(input.metric, current, value) ? 'lower fitness than stored: make sure it is not a bad day or a bad test' : null,
    ]
    const proposal: Proposal = { type: 'threshold', metric: input.metric, value, evidence: input.evidence }
    return compact({
      proposal,
      current: current !== null ? u.fmt(current) : 'not set',
      proposed: u.fmt(value),
      changePct: current ? round(((value - current) / current) * 100, 1) : null,
      flags: flags.filter(Boolean),
      ...pending(`${input.metric} → ${u.fmt(value)}`),
    })
  },
})

export const proposeWeek = defineTool({
  name: 'propose_week',
  kind: 'propose',
  description:
    'Propose a training week (Mon-Sun): one entry per session with date, type (swim/bike/run/strength/brick/rest/test), title ' +
    '(include the intensity, e.g. "Track 5×1 km @ 4:40"), minutes, an optional description and optional intervals.icu workout text. ' +
    "The response checks the app's plan rules (hard sessions on the same or consecutive days, max hard days, crowded days, " +
    'session caps) and estimates load. Fix hard violations unless the athlete asked for them. Accepted weeks are saved to the ' +
    'notebook as an agreed plan.',
  input: z.object({
    week_of: isoDate.describe('Any day of the week; normalised to its Monday.'),
    sessions: z.array(weekSessionSchema).min(1).max(21),
    rationale: z.string().max(1500).describe('Why this week looks like this (load, recovery, constraints).'),
  }),
  async handler(input, { data }) {
    const from = mondayOf(input.week_of)
    const to = addDays(from, 6)
    const outside = input.sessions.filter((s) => s.date < from || s.date > to).map((s) => s.date)
    if (outside.length) return { error: `Sessions outside ${from}..${to}: ${outside.join(', ')}` }

    const rules: RuleSession[] = input.sessions.map((s, i) => ({
      id: i + 1,
      type: s.type,
      title: s.title,
      // The rules classify from text; the model's own intensity label must win.
      description: [INTENSITY_WORD[s.intensity], s.description, s.workoutText].filter(Boolean).join('\n'),
      durationMin: s.durationMin,
      scheduledDate: s.date,
    }))
    // The model's own label decides easy/rest/hard; text classification only
    // for 'moderate' ("no hard climbing" in an easy ride's notes is not a hard day).
    const isHard = (s: RuleSession, i: number) => {
      const label = input.sessions[i]!.intensity
      return label === 'hard' || (label === 'moderate' && classifyIntensity(s) === 'hard')
    }
    const hardDates = rules.filter(isHard).map((s) => s.scheduledDate)
    const issues: { severity: 'hard' | 'soft'; message: string }[] = detectStacking([], hardDates).map((i) => ({
      severity: 'hard' as const,
      message: i.message,
    }))
    const hardDays = new Set(hardDates).size
    if (hardDays > MAX_HARD_DAYS_PER_WEEK) issues.push({ severity: 'hard', message: `${hardDays} hard days (max ${MAX_HARD_DAYS_PER_WEEK}).` })
    const perDay = new Map<string, number>()
    for (const s of rules) if (s.type !== 'rest') perDay.set(s.scheduledDate, (perDay.get(s.scheduledDate) ?? 0) + 1)
    for (const [d, c] of perDay) if (c > MAX_SESSIONS_PER_DAY) issues.push({ severity: 'soft', message: `${c} sessions on ${d}.` })
    for (const s of rules) {
      const cap = durationCapViolation(s.type, s.durationMin ?? 0)
      if (cap) issues.push({ severity: 'soft', message: `${s.scheduledDate}: ${cap}` })
    }
    const past = input.sessions.filter((s) => s.date < data.today).length

    const proposal: Proposal = {
      type: 'week',
      weekOf: from,
      sessions: [...input.sessions].sort((a, b) => a.date.localeCompare(b.date)),
      rationale: input.rationale,
    }
    return compact({
      proposal,
      summary: {
        minutes: rules.reduce((a, s) => a + (s.durationMin ?? 0), 0),
        estLoad: rules.reduce((a, s) => a + sessionLoad(s), 0),
        hardDays,
        byDay: Array.from({ length: 7 }, (_, i) => {
          const d = addDays(from, i)
          const ss = rules.map((s, i) => ({ s, hard: isHard(s, i) })).filter(({ s }) => s.scheduledDate === d)
          return `${weekday(d)} ${ss.map(({ s, hard }) => `${s.type} ${s.durationMin}'${hard ? ' HARD' : ''}`).join(' + ') || 'rest'}`
        }),
      },
      issues,
      note: past ? `${past} session(s) are dated before today (${data.today}).` : null,
      ...pending(`week of ${from}`),
    })
  },
})
