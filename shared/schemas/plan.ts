import { z } from 'zod'

/**
 * Plan domain — generation input (what the user supplies in the wizard) and
 * AI output (the structured JSON OpenAI returns).
 *
 * Generation:
 *   - Outline (phase + hoursTarget + deload/recovery placement + per-week race
 *     context) is computed deterministically in server/services/plan/skeleton.ts
 *     — no LLM involved.
 *   - Sessions (gpt-5-mini) → per-day workouts inside each week block.
 *
 * Validation policy:
 *   - Hard rules (rejected → re-prompt model): missing structure on a non-rest
 *     session, malformed enums, type errors, fields wildly out of range.
 *   - Soft drifts (auto-fixed in `normalizeStructure`): single-block sessions,
 *     block durations that don't sum to the session duration. LLMs are bad at
 *     arithmetic and we'd rather not pay for retries we can patch in code.
 *
 * Field caps below are deliberately generous: tight caps cost real money on
 * pointless retries when the model emits a natural string like
 * "65-75% FTP (low cadence 60-70 rpm)" instead of a terse one.
 */

export const planPhaseSchema = z.enum(['base', 'build', 'peak', 'taper', 'race', 'recovery'])
export type PlanPhase = z.infer<typeof planPhaseSchema>

export const sessionTypeSchema = z.enum([
  'swim',
  'bike',
  'run',
  'strength',
  'brick',
  'rest',
  'test',
])
export type PlanSessionType = z.infer<typeof sessionTypeSchema>

export const racePrioritySchema = z.enum(['A', 'B', 'C'])
export type RacePriority = z.infer<typeof racePrioritySchema>

export const periodizationSchema = z.enum([
  'three_build_one_deload',
  'two_build_one_deload',
  'four_build_one_deload',
  'linear',
])
export type PeriodizationModel = z.infer<typeof periodizationSchema>

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isoDate = z.string().regex(ISO_DATE, 'Use YYYY-MM-DD')

export const DAY_NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const
export type DayName = (typeof DAY_NAMES)[number]
export const dayNameSchema = z.enum(DAY_NAMES)

/**
 * `dayOfWeek` follows ISO: 1=Monday … 7=Sunday. We persist the numeric form on
 * plan_sessions; the wizard collects names because they read better in a form.
 */
export const DAY_TO_ISO: Record<DayName, number> = {
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
  sunday: 7,
}

export const planRaceInputSchema = z.object({
  raceId: z.number().int().positive(),
  priority: racePrioritySchema,
})

export const planGenerationInputSchema = z
  .object({
    startDate: isoDate,
    races: z
      .array(planRaceInputSchema)
      .min(1, 'Pick at least one race.')
      .max(3, 'A plan can target up to 3 races.')
      .refine((rs) => rs.filter((r) => r.priority === 'A').length === 1, {
        message: 'Exactly one race must be priority A.',
      })
      .refine((rs) => new Set(rs.map((r) => r.raceId)).size === rs.length, {
        message: 'Each race can only appear once.',
      }),
    weeklyHoursTarget: z.number().min(2).max(30),
    availableDays: z
      .array(dayNameSchema)
      .min(3, 'Pick at least 3 training days.')
      .refine((d) => new Set(d).size === d.length, 'Days must be unique.'),
    preferredLongRideDay: dayNameSchema,
    preferredLongRunDay: dayNameSchema,
    preferredRestDay: dayNameSchema,
    periodization: periodizationSchema,
    focusPrompt: z.string().max(2000).optional().nullable(),
    /**
     * 'full' fills every week up front. 'rolling' saves the outline (phases,
     * hours, focus per week) and fills each week when it comes up, with that
     * week's context (server/services/plan/weekFill.ts).
     */
    fillMode: z.enum(['full', 'rolling']).optional(),
  })
  .refine((v) => v.availableDays.includes(v.preferredLongRideDay), {
    message: 'Long ride day must be one of your training days.',
    path: ['preferredLongRideDay'],
  })
  .refine((v) => v.availableDays.includes(v.preferredLongRunDay), {
    message: 'Long run day must be one of your training days.',
    path: ['preferredLongRunDay'],
  })
  .refine((v) => !v.availableDays.includes(v.preferredRestDay), {
    message: 'Rest day must not be a training day.',
    path: ['preferredRestDay'],
  })

export type PlanGenerationInput = z.infer<typeof planGenerationInputSchema>

/* ───────────────────────── AI output: sessions pass ──────────────────────── */

/**
 * Per-block targets — what the athlete should aim at *inside* a step. Looser
 * than the session-level target because not every block has every dimension.
 */
// Limits sized to match what gpt-5/gpt-4 actually emit. The previous 40-char
// cap on pace/power/HR was tripping nearly every plan because the model writes
// natural strings like "65-75% FTP (low cadence 60-70 rpm, aerobic feel)" —
// strictly enforcing 40 chars caused expensive validation-retry loops with no
// real benefit to the renderer.
export const blockTargetSchema = z
  .object({
    // Zone is generally short ("Z2", "T-pace") but the model also writes
    // "Z2-Z3 progressive build" or "Z3 / sweet spot" — allow that without a
    // paid retry.
    zone: z.string().max(120).optional(),
    // RPE 0 is legitimate for the rest segments inside a set ("15s rest" =
    // no perceived exertion). The traditional 1-10 scale starts at 1 but the
    // model uses 0 to signal "this is rest" and we shouldn't reject it.
    rpe: z.number().min(0).max(10).optional(),
    pace: z.string().max(160).optional(),
    power: z.string().max(160).optional(),
    heartRate: z.string().max(160).optional(),
    notes: z.string().max(400).optional(),
  })
  .partial()

export type BlockTarget = z.infer<typeof blockTargetSchema>

/**
 * A step is a single segment of execution: one warmup, one rep, one cooldown.
 * Blocks compose steps either directly (`durationMin` on the block itself) or
 * via `reps` for interval sets like "8 × (1' hard / 1' easy)".
 */
export const sessionStepSchema = z.object({
  label: z.string().max(120).optional(),
  durationMin: z.number().min(0).max(180),
  target: blockTargetSchema.optional(),
})

export type SessionStep = z.infer<typeof sessionStepSchema>

export const SESSION_BLOCK_KINDS = ['warmup', 'main', 'set', 'cooldown', 'rest'] as const
export type SessionBlockKind = (typeof SESSION_BLOCK_KINDS)[number]

/**
 * Non-canonical block kinds the model legitimately reaches for, mapped to the
 * closest kind we render. "transition" (a brick's bike→run handover), "drill",
 * "activation", "tempo", etc. are all sensible coaching language but outside
 * our fixed set — and the renderer (StructuredWorkout.vue) only understands the
 * five canonical kinds.
 */
const BLOCK_KIND_SYNONYMS: Record<string, SessionBlockKind> = {
  warm: 'warmup',
  warmingup: 'warmup',
  wu: 'warmup',
  activation: 'warmup',
  prep: 'warmup',
  preparation: 'warmup',
  cool: 'cooldown',
  cd: 'cooldown',
  warmdown: 'cooldown',
  flush: 'cooldown',
  interval: 'set',
  intervals: 'set',
  rep: 'set',
  reps: 'set',
  repeat: 'set',
  repeats: 'set',
  repetition: 'set',
  mainset: 'set',
  work: 'main',
  steady: 'main',
  endurance: 'main',
  tempo: 'main',
  threshold: 'main',
  transition: 'main',
  brick: 'main',
  drill: 'main',
  drills: 'main',
  build: 'main',
  recovery: 'main',
  easy: 'main',
  effort: 'main',
}

/**
 * Lenient block-kind parser. A strict `z.enum` rejected anything outside the
 * five canonical kinds and forced an expensive validation retry the moment the
 * model wrote e.g. `"transition"`. Instead we normalise: canonical kinds pass
 * through, known synonyms map to the nearest canonical kind, and anything else
 * falls back to `"main"`. This makes block-kind validation effectively
 * un-failable — the model can never burn a retry on it again.
 */
export const sessionBlockKindSchema = z.preprocess((val) => {
  if (typeof val !== 'string') return val
  const key = val.toLowerCase().replace(/[^a-z]/g, '')
  if ((SESSION_BLOCK_KINDS as readonly string[]).includes(key)) return key
  return BLOCK_KIND_SYNONYMS[key] ?? 'main'
}, z.enum(SESSION_BLOCK_KINDS))

export const sessionBlockSchema = z.object({
  kind: sessionBlockKindSchema,
  label: z.string().max(160).optional(),
  durationMin: z.number().min(0).max(360),
  target: blockTargetSchema.optional(),
  /**
   * For interval / set blocks. `count × steps` plays out as: do every step in
   * order, then repeat the whole sequence `count - 1` more times. The block's
   * `durationMin` should equal `count * sum(steps[].durationMin)`.
   *
   * `count` is generous up to 60 because the model sometimes writes "30s on /
   * 30s off × 50" or similar tabata-style sessions; capping at 40 would force a
   * retry on what's actually valid output.
   */
  reps: z
    .object({
      count: z.number().int().min(1).max(60),
      steps: z.array(sessionStepSchema).min(1).max(6),
    })
    .optional(),
})

export type SessionBlock = z.infer<typeof sessionBlockSchema>

/**
 * Workout `target` is intentionally loose — the AI returns whatever description
 * makes sense for the session (zone, RPE, pace, intervals). We render it as
 * structured chips on the session card.
 *
 * `structure.blocks` is the canonical execution plan. Required for non-rest
 * sessions via the refine on `planSessionAiSchema`; the optional marker here
 * just means the outer `target` field is optional — when present, blocks must
 * be non-empty. Legacy plans without structure render via fallback parsing of
 * the `intervals` text.
 */
export const sessionTargetSchema = z
  .object({
    // Same justification as blockTargetSchema.zone — the model writes things
    // like "Z2 endurance / Z3 tempo finish" that are perfectly readable but
    // exceed 40 chars.
    zone: z.string().max(120).optional(),
    // See blockTargetSchema.rpe — 0 is legitimate for rest-style sessions.
    rpe: z.number().min(0).max(10).optional(),
    pacePerKm: z.string().max(160).optional(),
    power: z.string().max(160).optional(),
    heartRate: z.string().max(160).optional(),
    distanceKm: z.number().min(0).max(400).optional(),
    intervals: z.string().max(1200).optional(),
    notes: z.string().max(800).optional(),
    structure: z
      .object({
        blocks: z.array(sessionBlockSchema).min(1).max(40),
      })
      .optional(),
    /**
     * The workout in intervals.icu text syntax, written in the workout
     * builder. When present it is the source of truth: it is pushed verbatim,
     * and `structure.blocks` is derived from it (shared/workout/blocks.ts).
     */
    workoutText: z.string().max(6000).optional(),
    /** Set when the session came from a friend's "train with…" invite (shared_sessions.id). */
    sharedSessionId: z.number().int().positive().optional(),
  })
  .partial()

export type SessionTarget = z.infer<typeof sessionTargetSchema>

export const planSessionAiSchema = z
  .object({
    weekNumber: z.number().int().positive(),
    dayOfWeek: z.number().int().min(1).max(7),
    sessionKey: z.string().min(1).max(64),
    type: sessionTypeSchema,
    title: z.string().min(2).max(160),
    description: z.string().max(1200).optional().nullable(),
    durationMin: z.number().int().min(0).max(600).optional().nullable(),
    target: sessionTargetSchema.optional().default({}),
  })
  .superRefine((s, ctx) => {
    // Non-rest sessions MUST include target.structure.blocks. Without this the
    // UI renders a single flat slab instead of a real workout card, which is
    // the whole point of the structured-workout pipeline. Forcing it through
    // validation makes the generator's retry path correct the model output.
    //
    // Everything else about block shape (single-block sessions, block sums
    // that don't match the session duration) is fixable in code without
    // burning another paid round-trip. We post-process those in the generator
    // rather than rejecting the response and re-prompting.
    if (s.type === 'rest') return
    const blocks = s.target?.structure?.blocks
    if (!blocks || blocks.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['target', 'structure', 'blocks'],
        message:
          'Missing target.structure.blocks. Every non-rest session must include the structured-workout breakdown.',
      })
    }
  })

export const planSessionsBatchSchema = z.object({
  sessions: z.array(planSessionAiSchema).min(0).max(200),
})

export type PlanSessionAi = z.infer<typeof planSessionAiSchema>
export type PlanSessionsBatch = z.infer<typeof planSessionsBatchSchema>

/* ───────────────────────── API: active plan response ─────────────────────── */

export type ApiPlanRace = {
  raceId: number
  priority: RacePriority
  name: string
  distance: string
  raceDate: string
}

export type ApiPlanWeek = {
  weekNumber: number
  phase: PlanPhase
  /** Target training time for the week, in MINUTES. Backed by the
   *  `plan_weeks.target_load` column, which despite its name stores minutes
   *  (generator writes `hoursTarget * 60`), not TSS/training load — so the API
   *  deliberately doesn't expose a `targetLoad` field. */
  targetMinutes: number | null
  focus: string | null
  notes: string | null
  weekStartDate: string
}

export type ApiPlanSession = {
  id: number
  weekNumber: number
  dayOfWeek: number
  sessionKey: string
  type: PlanSessionType
  title: string
  description: string | null
  durationMin: number | null
  target: SessionTarget
  scheduledDate: string
  source: 'plan' | 'custom'
  /** True when a custom override is currently masking the AI-generated payload. */
  overridden: boolean
  /** Last push to the intervals.icu calendar, if any. */
  push?: ApiSessionPush | null
}

export type ApiSessionPush = {
  pushedAt: string
  /** The session changed (text, date, title or type) since it was pushed. */
  stale: boolean
  /** intervals parsed the pushed text differently from our preview. */
  parseMismatch: boolean
}

export type ApiPlan = {
  id: number
  name: string
  startDate: string
  endDate: string
  weeksCount: number
  status: 'active' | 'archived'
  generatedBy: 'ai' | 'manual'
  /** 'rolling': only the outline is planned ahead; each week is drafted when it comes up. */
  fillMode: 'full' | 'rolling'
  createdAt: string
  summary: string | null
  races: ApiPlanRace[]
  weeks: ApiPlanWeek[]
  sessions: ApiPlanSession[]
  /** Completion / skip state. Keyed by `${sessionKey}:${weekNumber}` because the
   *  same sessionKey is intentionally reused across weeks by the generator. */
  logs: Record<string, ApiSessionLogEntry>
  /** Per-week check-ins, keyed by weekNumber as string. */
  checkins: Record<string, ApiWeeklyCheckinEntry>
  /** Reconciliation: planned-session ↔ synced-workout matches for the active
   *  plan. Keyed by `${sessionKey}:${weekNumber}` (same key as `logs`) so the
   *  UI can join a session to the actual workout that fulfilled it. Only
   *  entries with something to show (a matched workout, or a review prompt)
   *  are included — unmatched sessions are simply absent. */
  reconciliation: Record<string, ApiSessionMatch>
}

export function sessionLogKey(sessionKey: string, weekNumber: number): string {
  return `${sessionKey}:${weekNumber}`
}

export type ApiSessionLogEntry = {
  sessionKey: string
  weekNumber: number
  status: 'completed' | 'skipped'
  actualDurationMin: number | null
  rpe: number | null
  notes: string | null
  updatedAt: string
  /** Where the completion came from. `'manual'` (or undefined) = the athlete
   *  logged it explicitly. `'auto'` = synthesized on the client from a
   *  reconciliation match (a synced workout) so aggregate progress counters
   *  reflect what was actually trained without a manual tap. Server payloads
   *  never set this — they are always manual. */
  source?: 'manual' | 'auto'
}

export type MatchStatus = 'matched_auto' | 'matched_review' | 'unmatched' | 'manual_locked'

/** A synced workout that the reconciliation engine paired with a planned
 *  session, flattened to just what the plan UI renders. */
export type ApiMatchWorkout = {
  externalId: string
  sport: string
  title: string | null
  date: string
  durationMin: number | null
  distanceKm: number | null
  avgHr: number | null
  avgPower: number | null
  trainingLoad: number | null
  rpe: number | null
}

export type ApiSessionMatch = {
  sessionKey: string
  weekNumber: number
  status: MatchStatus
  /** 0..1 engine confidence, or null when there is no scored candidate. */
  confidence: number | null
  reasonCodes: string[]
  /** Primary matched workout (the single workout, or the bike leg of a brick). */
  primary: ApiMatchWorkout | null
  /** Second leg of a brick composite match, when present. */
  secondary: ApiMatchWorkout | null
}

export type ApiWeeklyCheckinEntry = {
  weekNumber: number
  sleep: number | null
  soreness: number | null
  motivation: number | null
  comments: string | null
  checkinAt: string
}

export const PERIODIZATION_LABELS: Record<PeriodizationModel, string> = {
  three_build_one_deload: '3:1 (three build / one deload)',
  two_build_one_deload: '2:1 (two build / one deload)',
  four_build_one_deload: '4:1 (four build / one deload)',
  linear: 'Linear (no fixed deload cadence)',
}

export const PHASE_LABELS: Record<PlanPhase, string> = {
  base: 'Base',
  build: 'Build',
  peak: 'Peak',
  taper: 'Taper',
  race: 'Race',
  recovery: 'Recovery',
}
