import { and, eq, gte, inArray, or } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { resolveActivePlanId } from '../../utils/plan'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { mergePlanSessions } from '../../utils/plan-merge'
import { notify } from '../notifications/send'
import { insertCustomSession, weekAndDay } from '../plan/customSession'
import { evaluateWeek, type WeekRuleInput } from '../plan/weekRules'
import { findLibraryWorkout } from '../workouts/library'
import { getWorkoutSettings } from '../workouts/settings'
import { textToTarget, WorkoutTextError } from '../workouts/session'
import { loadEffectiveSession, removePushedSession, workoutSportFor } from '../sync/workoutPush'
import { acceptedFriendIds, firstName, getPeople } from './friendships'
import {
  absoluteTargetWarnings,
  type ApiSharedParticipant,
  type ApiSharedSession,
  type FriendPerson,
  type SharedSessionCreateInput,
  type SharedSport,
} from '~~/shared/friends'
import { classifyIntensity, type RuleSession } from '~~/shared/planRules'
import type { PlanSessionType, SessionTarget } from '~~/shared/schemas/plan'
import { checkWorkout } from '~~/shared/workout/check'
import { parseWorkout } from '~~/shared/workout/parse'
import { resolveWorkout } from '~~/shared/workout/resolve'
import { workoutSpecInputSchema } from '~~/shared/workout/spec'
import type { WorkoutSport } from '~~/shared/workout/types'

/**
 * "Train with…": one workout, several athletes.
 *
 * The workout is stored as intervals.icu text in RELATIVE targets (% threshold
 * pace, % FTP, zones), so each athlete's own numbers resolve it. Absolute
 * targets (a fixed pace or watts) are allowed but produce a warning.
 *
 * Plan rules: accepting adds a custom plan session on that date and runs the
 * week through the plan rules; a hard-day conflict is returned as a warning,
 * never blocks. Cancelling soft-deletes the linked plan sessions with the
 * `{deleted:true}` override and never removes a row.
 */

type SharedRow = typeof schema.sharedSessions.$inferSelect
type PartRow = typeof schema.sharedSessionParticipants.$inferSelect

/* ───────────────────────── workout source ───────────────────────── */

type ResolvedSource = {
  text: string | null
  spec: Record<string, unknown> | null
  planSessionId: number | null
  durationMin: number | null
  warnings: string[]
}

/**
 * Settings used to check a spec. The text stays relative, so the owner's own
 * thresholds only matter for validating the steps: an owner with no threshold
 * pace (or FTP) borrows the first invitee's, so they can still set up a
 * "% threshold" session for the group.
 */
async function settingsForShare(ownerId: string, inviteeIds: string[], sport: WorkoutSport) {
  const own = await getWorkoutSettings(ownerId)
  const merged = { ...own.settings[sport] }
  const keys = ['ftp', 'lthr', 'maxHr', 'thresholdPace', 'powerZones', 'hrZones', 'paceZones'] as const
  const missing = () => keys.some((k) => !merged[k])
  for (const id of inviteeIds) {
    if (!missing()) break
    const other = (await getWorkoutSettings(id)).settings[sport]
    for (const k of keys) if (!merged[k] && other[k]) (merged as Record<string, unknown>)[k] = other[k]
  }
  return { settings: merged, zoneCounts: own.zoneCounts[sport] }
}

async function resolveSource(ownerId: string, input: SharedSessionCreateInput): Promise<ResolvedSource> {
  const sport = input.sport
  const src = input.source
  const none: ResolvedSource = { text: null, spec: null, planSessionId: null, durationMin: null, warnings: [] }
  if (src.kind === 'none') return none

  if (src.kind === 'plan_session') {
    const s = await loadEffectiveSession(ownerId, src.planSessionId)
    if (!s) throw createError({ statusCode: 404, statusMessage: 'That plan session was not found in your active plan.' })
    if (workoutSportFor(s.type as PlanSessionType) !== sport) {
      throw createError({ statusCode: 400, statusMessage: `That plan session is a ${s.type}, not a ${sport}.` })
    }
    const text = s.target?.workoutText?.trim() ? s.target.workoutText : null
    return {
      text,
      spec: null,
      planSessionId: s.id,
      durationMin: s.durationMin,
      warnings: text ? [] : ['That plan session has no workout steps, so it is shared as a meet-up.'],
    }
  }

  if (src.kind === 'library') {
    const w = await findLibraryWorkout(ownerId, src.workoutId)
    if (!w) throw createError({ statusCode: 404, statusMessage: 'Workout not found in your library.' })
    if (w.sport !== sport) throw createError({ statusCode: 400, statusMessage: `That workout is a ${w.sport} workout.` })
    return { ...none, text: w.text }
  }

  // A WorkoutSpec: fill → checkWorkout → serialised text (never hand-written).
  const spec = workoutSpecInputSchema.safeParse(src.spec)
  if (!spec.success) throw createError({ statusCode: 400, statusMessage: 'The workout steps are not valid.' })
  const { settings, zoneCounts } = await settingsForShare(ownerId, input.inviteeIds, sport)
  const checked = checkWorkout(spec.data, {
    sport,
    settings,
    zoneCounts,
    targetSeconds: input.durationMin ? input.durationMin * 60 : null,
  })
  if (!checked.ok) {
    throw createError({ statusCode: 400, statusMessage: checked.problems.map((p) => p.message).join(' ') })
  }
  return { ...none, text: checked.text, spec: checked.spec as unknown as Record<string, unknown> }
}

/* ───────────────────────── read side ───────────────────────── */

function toApi(
  s: SharedRow,
  parts: PartRow[],
  people: Map<string, FriendPerson>,
  viewerId: string,
): ApiSharedSession | null {
  const owner = people.get(s.ownerId)
  const mine = parts.find((p) => p.userId === viewerId)
  if (!owner || !mine) return null
  const participants: ApiSharedParticipant[] = []
  for (const p of parts) {
    const person = people.get(p.userId)
    if (person) participants.push({ ...person, status: p.status, isOwner: p.userId === s.ownerId })
  }
  const sport = s.sport as SharedSport
  return {
    id: s.id,
    owner,
    sport,
    title: s.title,
    note: s.note,
    date: s.date,
    startTime: s.startTime,
    location: s.location,
    durationMin: s.durationMin,
    hasWorkout: !!s.workoutText,
    workoutText: s.workoutText,
    participants,
    myStatus: mine.status,
    iAmOwner: s.ownerId === viewerId,
    warnings: absoluteTargetWarnings(s.workoutText, sport as WorkoutSport),
  }
}

async function loadApi(ids: number[], viewerId: string): Promise<ApiSharedSession[]> {
  if (!ids.length) return []
  const db = useDb()
  const sessions = await db.query.sharedSessions.findMany({ where: inArray(schema.sharedSessions.id, ids) })
  const parts = await db.query.sharedSessionParticipants.findMany({
    where: inArray(schema.sharedSessionParticipants.sharedSessionId, ids),
  })
  const people = await getPeople([...new Set([...sessions.map((s) => s.ownerId), ...parts.map((p) => p.userId)])])
  return sessions
    .map((s) =>
      toApi(
        s,
        parts.filter((p) => p.sharedSessionId === s.id),
        people,
        viewerId,
      ),
    )
    .filter((s): s is ApiSharedSession => !!s)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? ''))
}

/** Upcoming (from athlete-local today) active shared sessions I'm in, plus invites waiting on me. */
export async function listSharedSessions(userId: string): Promise<{ upcoming: ApiSharedSession[]; invites: ApiSharedSession[] }> {
  const db = useDb()
  const today = await loadAthleteToday(userId)
  const mine = await db
    .select({ id: schema.sharedSessions.id, myStatus: schema.sharedSessionParticipants.status })
    .from(schema.sharedSessionParticipants)
    .innerJoin(schema.sharedSessions, eq(schema.sharedSessions.id, schema.sharedSessionParticipants.sharedSessionId))
    .where(
      and(
        eq(schema.sharedSessionParticipants.userId, userId),
        eq(schema.sharedSessions.status, 'active'),
        gte(schema.sharedSessions.date, today),
        or(
          eq(schema.sharedSessionParticipants.status, 'invited'),
          eq(schema.sharedSessionParticipants.status, 'accepted'),
        ),
      ),
    )
  const all = await loadApi(mine.map((m) => m.id), userId)
  return {
    invites: all.filter((s) => s.myStatus === 'invited'),
    upcoming: all.filter((s) => s.myStatus === 'accepted'),
  }
}

export async function getSharedSession(userId: string, id: number): Promise<ApiSharedSession | null> {
  return (await loadApi([id], userId))[0] ?? null
}

/** Number of shared-session invites waiting on `userId` (for Home). */
export async function countSessionInvites(userId: string): Promise<number> {
  const today = await loadAthleteToday(userId)
  const rows = await useDb()
    .select({ id: schema.sharedSessions.id })
    .from(schema.sharedSessionParticipants)
    .innerJoin(schema.sharedSessions, eq(schema.sharedSessions.id, schema.sharedSessionParticipants.sharedSessionId))
    .where(
      and(
        eq(schema.sharedSessionParticipants.userId, userId),
        eq(schema.sharedSessionParticipants.status, 'invited'),
        eq(schema.sharedSessions.status, 'active'),
        gte(schema.sharedSessions.date, today),
      ),
    )
  return rows.length
}

/* ───────────────────────── plan placement ───────────────────────── */

/** How hard a text workout is, from its resolved targets (not from words in a title). */
async function textIntensity(userId: string, text: string, sport: WorkoutSport): Promise<'easy' | 'moderate' | 'hard'> {
  const { settings, zoneCounts } = await getWorkoutSettings(userId)
  const doc = parseWorkout(text, { sport, zoneCounts: zoneCounts[sport] }).doc
  const resolved = resolveWorkout(doc, sport, settings[sport])
  let hard = 0
  let moderate = 0
  for (const st of resolved.timeline) {
    const hi = st.intensity ? Math.max(st.intensity.start, st.intensity.end) : 0
    const hardAt = st.primary === 'power' ? 0.88 : 0.95
    const modAt = st.primary === 'power' ? 0.76 : 0.88
    if (hi >= hardAt) hard += st.duration
    else if (hi >= modAt) moderate += st.duration
  }
  if (hard >= 300) return 'hard'
  return moderate >= 900 ? 'moderate' : 'easy'
}

/**
 * Add the shared session to `userId`'s active plan as a custom session and
 * judge the week with the plan rules. No plan, or a date outside it: no plan
 * row (the session still stands on /friends).
 */
async function placeInPlan(
  userId: string,
  s: SharedRow,
  title: string,
): Promise<{ planSessionId: number | null; warnings: string[] }> {
  const warnings: string[] = []
  const planId = await resolveActivePlanId(userId)
  if (!planId) return { planSessionId: null, warnings }
  const db = useDb()
  const plan = await db.query.trainingPlans.findFirst({
    where: eq(schema.trainingPlans.id, planId),
    columns: { startDate: true, endDate: true, weeksCount: true },
  })
  if (!plan) return { planSessionId: null, warnings }
  if (s.date < plan.startDate || s.date > plan.endDate) {
    return { planSessionId: null, warnings: [`${s.date} is outside your plan, so it was not added to it.`] }
  }
  const sport = s.sport as WorkoutSport
  const { weekNumber, dayOfWeek } = weekAndDay(plan.startDate, s.date)

  let target: SessionTarget = {}
  let durationMin: number | null = s.durationMin
  if (s.workoutText) {
    try {
      const t = await textToTarget(userId, s.workoutText, sport)
      target = t.target
      durationMin = t.durationMin
    } catch (err) {
      if (!(err instanceof WorkoutTextError)) throw err
      warnings.push('The workout steps could not be added to your plan, so it is a plain session.')
    }
  }
  const where = [s.startTime && `at ${s.startTime}`, s.location].filter(Boolean).join(', ')
  const description = [where && `Meet ${where}`, s.note].filter(Boolean).join('\n') || null
  target = { ...target, sharedSessionId: s.id }

  // Judge the week as it would look with this session.
  const before = await weekInputs(planId, weekNumber)
  const intensity = s.workoutText
    ? await textIntensity(userId, s.workoutText, sport)
    : classifyIntensity({ id: 0, type: sport, title, description, durationMin, scheduledDate: s.date } as RuleSession)
  const added: WeekRuleInput = {
    date: s.date,
    type: sport as PlanSessionType,
    title,
    durationMin: durationMin ?? 60,
    intensity: intensity === 'hard' ? 'hard' : intensity === 'moderate' ? 'moderate' : 'easy',
    description,
  }
  const monday = before.monday
  const baseIssues = new Set(evaluateWeek(monday, before.inputs, { labelOnly: true }).issues.map((i) => i.message))
  const newIssues = evaluateWeek(monday, [...before.inputs, added], { labelOnly: true }).issues.filter(
    (i) => !baseIssues.has(i.message),
  )
  for (const i of newIssues) warnings.push(`Plan rules: ${i.message}`)

  const row = await insertCustomSession(plan.startDate, {
    planId,
    weekNumber,
    dayOfWeek,
    scheduledDate: s.date,
    type: sport,
    title,
    description,
    durationMin,
    target: target as Record<string, unknown>,
  })
  return { planSessionId: row.id, warnings }
}

/** The week's effective sessions as rule inputs, and the week's Monday. */
async function weekInputs(planId: number, weekNumber: number): Promise<{ monday: string; inputs: WeekRuleInput[] }> {
  const db = useDb()
  const rows = await db.query.planSessions.findMany({
    where: and(eq(schema.planSessions.planId, planId), eq(schema.planSessions.weekNumber, weekNumber)),
  })
  const overrides = await db.query.customWorkouts.findMany({
    where: and(eq(schema.customWorkouts.planId, planId), eq(schema.customWorkouts.weekNumber, weekNumber)),
  })
  const moves = await db.query.sessionScheduleOverrides.findMany({
    where: and(
      eq(schema.sessionScheduleOverrides.planId, planId),
      eq(schema.sessionScheduleOverrides.weekNumber, weekNumber),
    ),
  })
  const merged = mergePlanSessions(rows, overrides, moves)
  const plan = await db.query.trainingPlans.findFirst({
    where: eq(schema.trainingPlans.id, planId),
    columns: { startDate: true },
  })
  const monday = plan ? mondayOfWeek(plan.startDate, weekNumber) : (merged[0]?.scheduledDate ?? '1970-01-05')
  const inputs: WeekRuleInput[] = merged
    .filter((s) => s.type !== 'rest')
    .map((s) => {
      const rule = {
        id: s.id,
        type: s.type as PlanSessionType,
        title: s.title,
        description: s.description,
        durationMin: s.durationMin,
        target: s.target as Partial<SessionTarget>,
        scheduledDate: s.scheduledDate,
      }
      const intensity = classifyIntensity(rule)
      return {
        date: s.scheduledDate,
        type: s.type as PlanSessionType,
        title: s.title,
        durationMin: s.durationMin ?? 0,
        intensity: intensity === 'hard' ? 'hard' : intensity === 'moderate' ? 'moderate' : 'easy',
        description: s.description,
      } satisfies WeekRuleInput
    })
  return { monday, inputs }
}

function mondayOfWeek(planStart: string, weekNumber: number): string {
  const d = new Date(`${planStart}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + (weekNumber - 1) * 7)
  return d.toISOString().slice(0, 10)
}

/* ───────────────────────── create / respond / cancel ───────────────────────── */

export async function createSharedSession(
  ownerId: string,
  input: SharedSessionCreateInput,
): Promise<{ session: ApiSharedSession; warnings: string[]; planSessionId: number | null }> {
  const invitees = [...new Set(input.inviteeIds)].filter((id) => id !== ownerId)
  if (!invitees.length) throw createError({ statusCode: 400, statusMessage: 'Pick at least one friend to invite.' })
  const friends = new Set(await acceptedFriendIds(ownerId))
  if (invitees.some((id) => !friends.has(id))) {
    throw createError({ statusCode: 400, statusMessage: 'You can only invite accepted friends.' })
  }

  const src = await resolveSource(ownerId, input)
  const warnings = [...src.warnings, ...absoluteTargetWarnings(src.text, input.sport as WorkoutSport)]
  const db = useDb()

  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.sharedSessions)
      .values({
        ownerId,
        sport: input.sport,
        title: input.title,
        note: input.note || null,
        date: input.date,
        startTime: input.startTime || null,
        location: input.location || null,
        durationMin: input.durationMin ?? src.durationMin,
        spec: src.spec,
        workoutText: src.text,
      })
      .returning()
    await tx.insert(schema.sharedSessionParticipants).values([
      { sharedSessionId: row!.id, userId: ownerId, status: 'accepted', planSessionId: src.planSessionId, respondedAt: new Date() },
      ...invitees.map((userId) => ({ sharedSessionId: row!.id, userId, status: 'invited' as const })),
    ])
    return row!
  })

  // The owner who didn't start from a plan session gets it in their plan too.
  let planSessionId = src.planSessionId
  if (planSessionId === null) {
    const placed = await placeInPlan(ownerId, created, created.title)
    planSessionId = placed.planSessionId
    warnings.push(...placed.warnings)
    if (planSessionId) {
      await db
        .update(schema.sharedSessionParticipants)
        .set({ planSessionId })
        .where(
          and(
            eq(schema.sharedSessionParticipants.sharedSessionId, created.id),
            eq(schema.sharedSessionParticipants.userId, ownerId),
          ),
        )
    }
  }

  const people = await getPeople([ownerId])
  const ownerName = people.get(ownerId)?.name ?? 'A friend'
  for (const userId of invitees) {
    await notify({
      userId,
      kind: 'shared_session_invite',
      dedupeKey: `shared-session:${created.id}:${userId}`,
      subject: `${firstName(ownerName)} invited you to train together`,
      text: `${ownerName} invited you to "${created.title}" on ${created.date}${created.startTime ? ` at ${created.startTime}` : ''}${created.location ? ` (${created.location})` : ''}. Accept it to drop it into your plan with your own paces and power.`,
      href: '/friends?tab=together',
    })
  }

  const session = (await getSharedSession(ownerId, created.id))!
  return { session, warnings, planSessionId }
}

/** Accept or decline an invite. Accepting adds the plan session when the athlete has an active plan. */
export async function respondSharedSession(
  userId: string,
  id: number,
  accept: boolean,
): Promise<{ session: ApiSharedSession; planSessionId: number | null; warnings: string[] }> {
  const db = useDb()
  const s = await db.query.sharedSessions.findFirst({ where: eq(schema.sharedSessions.id, id) })
  const part = await db.query.sharedSessionParticipants.findFirst({
    where: and(eq(schema.sharedSessionParticipants.sharedSessionId, id), eq(schema.sharedSessionParticipants.userId, userId)),
  })
  if (!s || !part) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  if (s.status !== 'active') throw createError({ statusCode: 410, statusMessage: 'This session was cancelled.' })
  if (s.ownerId === userId) throw createError({ statusCode: 400, statusMessage: 'You created this session.' })

  let planSessionId = part.planSessionId
  const warnings: string[] = []
  if (accept && part.status !== 'accepted') {
    const owner = (await getPeople([s.ownerId])).get(s.ownerId)
    const placed = await placeInPlan(userId, s, `${s.title} with ${firstName(owner?.name ?? 'a friend')}`)
    planSessionId = placed.planSessionId
    warnings.push(...placed.warnings)
    warnings.push(...absoluteTargetWarnings(s.workoutText, s.sport as WorkoutSport))
  }
  if (!accept && part.status === 'accepted') {
    await softDeleteLinkedSession(userId, part.planSessionId)
    planSessionId = null
  }
  await db
    .update(schema.sharedSessionParticipants)
    .set({ status: accept ? 'accepted' : 'declined', planSessionId, respondedAt: new Date() })
    .where(and(eq(schema.sharedSessionParticipants.sharedSessionId, id), eq(schema.sharedSessionParticipants.userId, userId)))
  return { session: (await getSharedSession(userId, id))!, planSessionId, warnings }
}

/**
 * Soft-delete a plan session created from a shared session with the
 * `{deleted:true}` custom-workout override (`mergePlanSessions` drops it).
 * Never deletes the row. A session the athlete already logged is kept.
 */
async function softDeleteLinkedSession(userId: string, planSessionId: number | null): Promise<boolean> {
  if (!planSessionId) return false
  const db = useDb()
  const row = await db.query.planSessions.findFirst({ where: eq(schema.planSessions.id, planSessionId) })
  if (!row) return false
  const log = await db.query.sessionLogs.findFirst({
    where: and(
      eq(schema.sessionLogs.userId, userId),
      eq(schema.sessionLogs.sessionKey, row.sessionKey),
      eq(schema.sessionLogs.weekNumber, row.weekNumber),
    ),
  })
  if (log && (log.completed || log.skipped)) return false
  const prev =
    (
      await db.query.customWorkouts.findFirst({
        where: and(
          eq(schema.customWorkouts.planId, row.planId),
          eq(schema.customWorkouts.sessionKey, row.sessionKey),
          eq(schema.customWorkouts.weekNumber, row.weekNumber),
        ),
      })
    )?.payload ?? {}
  await db
    .insert(schema.customWorkouts)
    .values({ planId: row.planId, sessionKey: row.sessionKey, weekNumber: row.weekNumber, payload: { ...prev, deleted: true } })
    .onConflictDoUpdate({
      target: [schema.customWorkouts.planId, schema.customWorkouts.sessionKey, schema.customWorkouts.weekNumber],
      set: { payload: { ...prev, deleted: true }, updatedAt: new Date() },
    })
  // If it was pushed to the watch calendar, take it off (never throws).
  await removePushedSession(userId, row.planId, row.weekNumber, row.sessionKey).catch(() => null)
  return true
}

/**
 * Owner cancels: the session is marked cancelled and every participant's
 * linked plan session is soft-deleted (unless already logged). The owner's
 * own plan session is only removed if it was created for this shared session.
 */
export async function cancelSharedSession(ownerId: string, id: number): Promise<{ removedPlanSessions: number }> {
  const db = useDb()
  const s = await db.query.sharedSessions.findFirst({ where: eq(schema.sharedSessions.id, id) })
  if (!s || s.ownerId !== ownerId) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  if (s.status === 'cancelled') return { removedPlanSessions: 0 }
  const parts = await db.query.sharedSessionParticipants.findMany({
    where: eq(schema.sharedSessionParticipants.sharedSessionId, id),
  })
  let removed = 0
  for (const p of parts) {
    if (!p.planSessionId) continue
    // The owner's plan session that pre-existed (started from a plan session) is left alone.
    if (p.userId === ownerId) {
      const row = await db.query.planSessions.findFirst({ where: eq(schema.planSessions.id, p.planSessionId) })
      const t = (row?.target ?? {}) as { sharedSessionId?: number }
      if (t.sharedSessionId !== id) continue
    }
    if (await softDeleteLinkedSession(p.userId, p.planSessionId)) removed++
  }
  await db
    .update(schema.sharedSessions)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(eq(schema.sharedSessions.id, id))
  return { removedPlanSessions: removed }
}
