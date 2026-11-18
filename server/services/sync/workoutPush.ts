import { createHash } from 'node:crypto'
import { and, desc, eq, gte, isNotNull, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { decryptSecret } from '../../utils/crypto'
import { resolveActiveSession } from '../../utils/plan'
import {
  createEvents,
  deleteEventsByExternalId,
  type IntervalsIcuCredentials,
  type IntervalsParsedWorkout,
} from './intervalsIcu'
import type { PlanSessionType, SessionTarget } from '~~/shared/schemas/plan'
import { parseWorkout } from '~~/shared/workout/parse'
import { compareDocs, type DocDiff } from '~~/shared/workout/compare'
import { usualPoolLength, withPoolLength } from '~~/shared/workout/pool'
import { userLiveWorkouts } from '../../utils/workouts'
import type { WorkoutSport, WorkoutStep } from '~~/shared/workout/types'

/**
 * Push a planned session to intervals.icu as a calendar WORKOUT. From there
 * intervals.icu's own Garmin Connect upload (Settings → "Upload planned
 * workouts") relays today/tomorrow's workouts to the watch — we never touch
 * Garmin directly.
 *
 * Sessions written in the workout builder carry `target.workoutText`, which is
 * already intervals syntax and is sent verbatim. Older AI sessions are
 * converted from their blocks as described below.
 *
 * The session's `target.structure.blocks` is converted to intervals.icu's
 * text-syntax `description` (the only structured-workout format their API
 * accepts — a JSON `workout_doc` is not supported). Their parser is strict and
 * effectively all-or-nothing, so the grammar matters:
 *   - line shape is `- [cue] [duration] [intensity]`; the cue is any text
 *     BEFORE the first duration. A cue must therefore not contain a duration
 *     token (`20s`, `3'`) or it's read as the duration and the line breaks —
 *     so cleanLabel() strips every digit-bearing token from labels.
 *   - bike → event target POWER; tokens are `%FTP` (`65-75%`) or `Z2` (a bare
 *     zone is a POWER zone).
 *   - run/swim → event target PACE; a bare `Z2` is a power zone, so we suffix
 *     ` Pace` → `Z2 Pace` (or an absolute `4:30/km Pace`). The athlete's
 *     intervals.icu FTP / threshold pace / zones must be set for the device
 *     targets to resolve.
 */

export class WorkoutPushError extends Error {
  readonly statusCode: number
  constructor(message: string, statusCode = 400) {
    super(message)
    this.name = 'WorkoutPushError'
    this.statusCode = statusCode
  }
}

export type IntervalsActivityTarget = 'POWER' | 'HR' | 'PACE'

export type IntervalsIcuEvent = {
  category: 'WORKOUT'
  start_date_local: string
  type: string
  name: string
  description: string
  moving_time?: number
  target?: IntervalsActivityTarget
  external_id: string
}

/** The fields of a (possibly override-merged) session the converter needs. */
export type PushableSession = {
  type: PlanSessionType
  title: string
  description: string | null
  durationMin: number | null
  target: SessionTarget
  scheduledDate: string
}

/** Loose target shape shared by session- and block-level targets. */
type AnyTarget = {
  zone?: string
  power?: string
  heartRate?: string
  pace?: string
  pacePerKm?: string
  rpe?: number
  notes?: string
}

/** intervals.icu activity type per session type. `null` = not pushable. */
const ACTIVITY_TYPE: Record<PlanSessionType, string | null> = {
  run: 'Run',
  bike: 'Ride',
  swim: 'Swim',
  brick: 'Ride', // bike-leg approximation; brick handled loosely for now
  strength: 'WeightTraining',
  test: 'Workout',
  rest: null,
}

function eventTarget(type: PlanSessionType): IntervalsActivityTarget | undefined {
  if (type === 'bike' || type === 'brick') return 'POWER'
  if (type === 'run' || type === 'swim') return 'PACE'
  return undefined
}

/* ───────────────────────── intensity extraction ───────────────────────── */

/** First `%FTP` token across the given strings → `65-75%` or `70%`. */
function extractPercent(...strings: Array<string | undefined>): string | null {
  for (const s of strings) {
    if (!s) continue
    const range = s.match(/(\d{1,3})\s*(?:[-–]|to)\s*(\d{1,3})\s*%/i)
    if (range) return `${range[1]}-${range[2]}%`
    const single = s.match(/(\d{1,3})\s*%/)
    if (single) return `${single[1]}%`
  }
  return null
}

/** First training-zone token → `Z2` or `Z2-Z3`. */
function extractZone(...strings: Array<string | undefined>): string | null {
  for (const s of strings) {
    if (!s) continue
    const range = s.match(/z\s*([1-5])\s*[-–]\s*z?\s*([1-5])/i)
    if (range) return `Z${range[1]}-Z${range[2]}`
    const single = s.match(/z\s*([1-5])\b/i)
    if (single) return `Z${single[1]}`
  }
  return null
}

/** First `m:ss` pace token (must be tied to a /km or /mi unit) → `4:30/km`. */
function extractPace(...strings: Array<string | undefined>): string | null {
  for (const s of strings) {
    if (!s) continue
    const range = s.match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})\s*\/?\s*(km|mi)/i)
    if (range?.[1] && range[2] && range[3]) return `${range[1]}-${range[2]}/${range[3].toLowerCase()}`
    const single = s.match(/(\d{1,2}:\d{2})\s*\/\s*(km|mi)/i)
    if (single?.[1] && single[2]) return `${single[1]}/${single[2].toLowerCase()}`
  }
  return null
}

/**
 * Best-effort intensity token for one step, biased to the dimension the device
 * actually uses for that sport. Returns null for a steady/untargeted step.
 *
 * Run/swim zones get a ` Pace` suffix: a bare `Z2` is a POWER zone in the
 * grammar, so an unsuffixed zone on a run silently resolves to power.
 */
function intensityFor(type: PlanSessionType, t?: AnyTarget): string | null {
  if (!t) return null
  const pace = t.pace ?? t.pacePerKm
  if (type === 'bike' || type === 'brick') {
    return extractPercent(t.power, t.zone) ?? extractZone(t.zone, t.power)
  }
  if (type === 'run' || type === 'swim') {
    const zone = extractZone(t.zone)
    if (zone) return `${zone} Pace`
    const abs = extractPace(pace)
    if (abs) return `${abs} Pace`
    return null
  }
  return extractZone(t.zone) ?? extractPercent(t.power)
}

/* ───────────────────────── description builder ───────────────────────── */

/** Whole minutes → `15m`; otherwise seconds → `90s`. `null` for non-positive. */
function formatDuration(min: number | undefined): string | null {
  if (typeof min !== 'number' || !Number.isFinite(min) || min <= 0) return null
  const sec = Math.round(min * 60)
  return sec % 60 === 0 ? `${sec / 60}m` : `${sec}s`
}

/**
 * A step cue is the free text BEFORE the first duration. The parser stops
 * reading the cue at the first duration/intensity token, so any digit-bearing
 * word in a label (`20s`, `3'`, `4:30/km`, `110%`) would be mis-read as the
 * step's duration. We drop every digit-bearing and pure-symbol token, leaving
 * the descriptive words ("stride", "easy jog recovery", "Warmup").
 */
function cleanLabel(s: string | undefined): string | null {
  if (!s) return null
  const kept = s
    .replace(/[\r\n,]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok && !/\d/.test(tok) && /[a-z]/i.test(tok))
  const c = kept.join(' ').replace(/[()[\]{}]/g, '').replace(/\s+/g, ' ').trim()
  if (!c) return null
  return c.length > 40 ? c.slice(0, 40).trim() : c
}

function stepLine(
  type: PlanSessionType,
  durationMin: number | undefined,
  target: AnyTarget | undefined,
  label: string | undefined,
): string | null {
  const dur = formatDuration(durationMin)
  if (!dur) return null
  // Grammar order: `- [cue] [duration] [intensity]`.
  const parts = ['-']
  const cue = cleanLabel(label)
  if (cue) parts.push(cue)
  parts.push(dur)
  const intensity = intensityFor(type, target)
  if (intensity) parts.push(intensity)
  return parts.join(' ')
}

type Block = NonNullable<NonNullable<SessionTarget['structure']>['blocks']>[number]

/** Cue for a non-rep block: its cleaned label, else the phase keyword. */
function blockCue(block: Block): string | undefined {
  const lbl = cleanLabel(block.label)
  if (lbl) return lbl
  if (block.kind === 'warmup') return 'Warmup'
  if (block.kind === 'cooldown') return 'Cooldown'
  return undefined
}

/** Builder sport for a session type (bricks push as their bike leg). */
export function workoutSportFor(type: PlanSessionType): WorkoutSport | null {
  if (type === 'run') return 'run'
  if (type === 'bike' || type === 'brick') return 'bike'
  if (type === 'swim') return 'swim'
  return null
}

/** The builder's text, when the session was written in the workout builder. */
function workoutText(session: PushableSession): string | null {
  const t = session.target?.workoutText
  return typeof t === 'string' && t.trim() ? t : null
}

/**
 * Event-level target for a text workout: the sport's natural dimension when
 * the steps use it, else whichever dimension they do use.
 */
function eventTargetFromText(text: string, type: PlanSessionType): IntervalsActivityTarget | undefined {
  const sport = workoutSportFor(type)
  if (!sport) return undefined
  const used = new Set<IntervalsActivityTarget>()
  const visit = (st: WorkoutStep) => {
    if (st.power) used.add('POWER')
    if (st.hr) used.add('HR')
    if (st.pace) used.add('PACE')
    st.steps?.forEach(visit)
  }
  parseWorkout(text, { sport }).doc.steps.forEach(visit)
  const order: IntervalsActivityTarget[] = sport === 'bike' ? ['POWER', 'HR', 'PACE'] : ['PACE', 'HR', 'POWER']
  return order.find((t) => used.has(t))
}

export function buildDescription(session: PushableSession): string {
  const text = workoutText(session)
  if (text) return text
  const blocks = session.target?.structure?.blocks
  const lines: string[] = []

  if (blocks?.length) {
    for (const block of blocks) {
      if (block.reps && block.reps.steps?.length) {
        const stepLines = block.reps.steps
          .map((st) => stepLine(session.type, st.durationMin, st.target ?? block.target, st.label))
          .filter((x): x is string => x !== null)
        if (stepLines.length) {
          lines.push(`${block.reps.count}x`, ...stepLines, '')
        }
      } else {
        const line = stepLine(session.type, block.durationMin, block.target, blockCue(block))
        if (line) lines.push(line, '')
      }
    }
  }

  const desc = lines.join('\n').trim()
  if (desc) return desc

  // Fallback for legacy/structureless sessions: one steady step, else prose.
  const dur = formatDuration(session.durationMin ?? undefined)
  if (dur) {
    const intensity = intensityFor(session.type, session.target as AnyTarget)
    return ['-', dur, intensity ?? undefined].filter(Boolean).join(' ')
  }
  return session.description?.trim() || session.title
}

function totalSeconds(session: PushableSession): number | undefined {
  if (typeof session.durationMin === 'number' && session.durationMin > 0) {
    return Math.round(session.durationMin * 60)
  }
  const blocks = session.target?.structure?.blocks
  if (blocks?.length) {
    const sum = blocks.reduce((acc, b) => acc + (b.durationMin ?? 0), 0)
    if (sum > 0) return Math.round(sum * 60)
  }
  return undefined
}

/**
 * Pure conversion: planned session → intervals.icu calendar event. Throws
 * WorkoutPushError for session types that have no workout to push (rest).
 */
export function buildIntervalsEvent(
  session: PushableSession,
  opts: { externalId: string; startTimeLocal?: string },
): IntervalsIcuEvent {
  const activityType = ACTIVITY_TYPE[session.type]
  if (!activityType) {
    throw new WorkoutPushError(`${session.type} sessions have no workout to push.`)
  }
  const time = opts.startTimeLocal ?? '06:00:00'
  const text = workoutText(session)
  const event: IntervalsIcuEvent = {
    category: 'WORKOUT',
    start_date_local: `${session.scheduledDate}T${time}`,
    type: activityType,
    name: session.title,
    description: buildDescription(session),
    // Text workouts: intervals computes the duration from the steps itself.
    moving_time: text ? undefined : totalSeconds(session),
    target: text ? eventTargetFromText(text, session.type) : eventTarget(session.type),
    external_id: opts.externalId,
  }
  if (event.moving_time === undefined) delete event.moving_time
  if (event.target === undefined) delete event.target
  return event
}

export function pushExternalId(planId: number, weekNumber: number, sessionKey: string): string {
  return `triplan-${planId}-w${weekNumber}-${sessionKey}`
}

/** Fingerprint of what reaches intervals, to tell whether a pushed session changed since. */
export function eventContentHash(event: IntervalsIcuEvent): string {
  const { start_date_local, type, name, description, target } = event
  return createHash('sha1')
    .update(JSON.stringify([start_date_local.slice(0, 10), type, name, description, target ?? null]))
    .digest('hex')
}

/* ───────────────────────── orchestration ───────────────────────── */

export async function requireCreds(userId: string): Promise<IntervalsIcuCredentials> {
  const config = await useDb().query.intervalsIcuConfig.findFirst({
    where: eq(schema.intervalsIcuConfig.userId, userId),
  })
  if (!config?.athleteId || !config.apiKeyEncrypted || !config.connected) {
    throw new WorkoutPushError(
      'intervals.icu is not connected. Connect it in Settings → Sync first.',
    )
  }
  return { athleteId: config.athleteId, apiKey: decryptSecret(config.apiKeyEncrypted) }
}

export type EffectiveSession = PushableSession & {
  id: number
  planId: number
  weekNumber: number
  sessionKey: string
  source: 'plan' | 'custom'
}

/**
 * The effective (override-merged) session from the user's active plan.
 * Applies the custom override and schedule move for AI-generated rows; custom
 * rows are authoritative in place. Mirrors the merge in api/plan/active.get.ts.
 */
export async function loadEffectiveSession(userId: string, sessionId: number): Promise<EffectiveSession | null> {
  const db = useDb()
  const resolved = await resolveActiveSession(userId, sessionId)
  if (!resolved) return null
  const { session, planId } = resolved

  const effective: EffectiveSession = {
    id: session.id,
    planId,
    weekNumber: session.weekNumber,
    sessionKey: session.sessionKey,
    source: session.source as 'plan' | 'custom',
    type: session.type as PlanSessionType,
    title: session.title,
    description: session.description,
    durationMin: session.durationMin,
    target: (session.target ?? {}) as SessionTarget,
    scheduledDate: session.scheduledDate,
  }

  if (session.source === 'plan') {
    const [override, move] = await Promise.all([
      db.query.customWorkouts.findFirst({
        where: and(
          eq(schema.customWorkouts.planId, planId),
          eq(schema.customWorkouts.sessionKey, session.sessionKey),
          eq(schema.customWorkouts.weekNumber, session.weekNumber),
        ),
      }),
      db.query.sessionScheduleOverrides.findFirst({
        where: and(
          eq(schema.sessionScheduleOverrides.planId, planId),
          eq(schema.sessionScheduleOverrides.sessionKey, session.sessionKey),
          eq(schema.sessionScheduleOverrides.weekNumber, session.weekNumber),
        ),
      }),
    ])
    const o = override?.payload as Record<string, unknown> | undefined
    if (o) {
      if (o.type) effective.type = o.type as PlanSessionType
      if (typeof o.title === 'string') effective.title = o.title
      if ('description' in o) effective.description = (o.description as string | null) ?? null
      if ('durationMin' in o) effective.durationMin = (o.durationMin as number | null) ?? null
      if (o.target) effective.target = o.target as SessionTarget
    }
    if (move?.newDate) effective.scheduledDate = move.newDate
  }
  return effective
}

export type PushResult = {
  event: IntervalsIcuEvent
  /** Where intervals' parse of the pushed text differs from ours (empty = identical). */
  parseDiffs: DocDiff[]
  intervals: { eventId: number | null; load: number | null; movingTime: number | null }
}

/**
 * Push the effective session to intervals.icu and remember what was sent.
 * Idempotent: re-pushing upserts the same event via `external_id`.
 */
export async function pushPlanSession(userId: string, sessionId: number): Promise<PushResult> {
  const creds = await requireCreds(userId)
  const effective = await loadEffectiveSession(userId, sessionId)
  if (!effective) throw new WorkoutPushError('Session not found in your active plan.', 404)
  if (effective.type === 'rest') {
    throw new WorkoutPushError('Rest days have nothing to push.')
  }

  const externalId = pushExternalId(effective.planId, effective.weekNumber, effective.sessionKey)
  return sendAndRecord(userId, creds, buildIntervalsEvent(effective, { externalId }), effective.type)
}

/**
 * Length (m) of the pool the athlete has swum in most over their last ten pool
 * swims in the past 120 days (from the watch file), else null.
 */
export async function athletePoolLengthM(userId: string): Promise<number | null> {
  const w = schema.intervalsIcuWorkouts
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10)
  const len = sql<number | null>`(${w.payload}->>'swimPoolLengthM')::numeric`
  const rows = await useDb()
    .select({ len })
    .from(w)
    .where(
      and(userLiveWorkouts(userId), eq(w.sportType, 'swim'), gte(w.workoutDate, since), isNotNull(len)),
    )
    .orderBy(desc(w.workoutDate))
    .limit(10)
  return usualPoolLength(rows.map((r) => (r.len === null ? null : Number(r.len))))
}

/**
 * Upsert one event on the intervals.icu calendar, compare intervals' parse of
 * it with ours, and remember what was sent (workout_pushes).
 *
 * Swims get a `pool length:` line for the athlete's usual pool, because
 * intervals otherwise sends 25 m and the watch locks that in (see
 * shared/workout/pool.ts). The content hash is taken before that line is
 * added, so the stale checks, which rebuild the event without it, still match.
 */
export async function sendAndRecord(
  userId: string,
  creds: IntervalsIcuCredentials,
  planned: IntervalsIcuEvent,
  type: PlanSessionType,
): Promise<PushResult> {
  const event =
    type === 'swim'
      ? { ...planned, description: withPoolLength(planned.description, await athletePoolLengthM(userId)) }
      : planned
  const res = (await createEvents(creds, [event], { upsert: true })) as IntervalsParsedWorkout[] | null
  const echoed = Array.isArray(res) ? res[0] : undefined

  // Compare intervals' parse of what we sent with our own.
  const sport = workoutSportFor(type)
  const parseDiffs =
    sport && echoed?.workout_doc
      ? compareDocs(parseWorkout(event.description, { sport }).doc, echoed.workout_doc as { steps?: WorkoutStep[] })
      : []

  const intervals = {
    eventId: typeof echoed?.id === 'number' ? echoed.id : null,
    load: typeof echoed?.icu_training_load === 'number' ? echoed.icu_training_load : null,
    movingTime: typeof echoed?.moving_time === 'number' ? echoed.moving_time : null,
  }

  const row = {
    userId,
    externalId: event.external_id,
    intervalsEventId: intervals.eventId,
    eventDate: event.start_date_local.slice(0, 10),
    contentHash: eventContentHash(planned),
    parseDiffs,
    intervalsLoad: intervals.load,
    intervalsMovingTime: intervals.movingTime,
    pushedAt: new Date(),
  }
  await useDb()
    .insert(schema.workoutPushes)
    .values(row)
    .onConflictDoUpdate({
      target: [schema.workoutPushes.userId, schema.workoutPushes.externalId],
      set: row,
    })

  return { event, parseDiffs, intervals }
}

/**
 * Remove a pushed session's event from the intervals.icu calendar (when the
 * session is deleted). No-op if it was never pushed. Never throws: returns a
 * warning string instead, so a failed cleanup doesn't block the delete.
 */
export async function removePushedSession(
  userId: string,
  planId: number,
  weekNumber: number,
  sessionKey: string,
): Promise<string | null> {
  return removePushedEvent(userId, pushExternalId(planId, weekNumber, sessionKey))
}

/** Delete one pushed event (by our external id) from intervals and forget it. Never throws. */
export async function removePushedEvent(userId: string, externalId: string): Promise<string | null> {
  const db = useDb()
  const pushed = await db.query.workoutPushes.findFirst({
    where: and(eq(schema.workoutPushes.userId, userId), eq(schema.workoutPushes.externalId, externalId)),
  })
  if (!pushed) return null
  try {
    const creds = await requireCreds(userId)
    await deleteEventsByExternalId(creds, [externalId])
    await db.delete(schema.workoutPushes).where(eq(schema.workoutPushes.id, pushed.id))
    return null
  } catch (err) {
    console.warn(`[workoutPush] user=${userId} could not delete intervals event ${externalId}:`, err)
    return 'The workout is still on your intervals.icu calendar. Delete it there.'
  }
}
