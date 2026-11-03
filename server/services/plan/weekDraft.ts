import { and, desc, eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { getWorkoutSettings } from '../workouts/settings'
import { pushPlanSession, removePushedSession, WorkoutPushError, workoutSportFor } from '../sync/workoutPush'
import { mergePlanSessions } from '../../utils/plan-merge'
import { parseWorkout } from '~~/shared/workout/parse'
import { resolveWorkout } from '~~/shared/workout/resolve'
import { workoutToBlocks } from '~~/shared/workout/blocks'
import type { SessionTarget } from '~~/shared/schemas/plan'
import type { ApiWeekDraft, WeekDraftSession, WeekDraftSummary } from '~~/shared/schemas/weekDraft'
import { saveDraft, toApiDraft } from './weekCheck'
import { addDaysIso } from '~~/shared/planRules'
import type { DraftWriter } from '../coachTools/types'
import type { PlanSessionAi } from '~~/shared/schemas/plan'

/**
 * Week drafts → the plan. Accepting a draft replaces that week's sessions:
 * AI-planned rows are soft-deleted with a `{deleted: true}` override (the
 * plan-merge convention), custom rows are removed, and sessions that already
 * have a log are kept. Pushed events of replaced sessions are removed from
 * intervals.icu. Optionally pushes the new week straight away.
 */

export async function latestWeekDraft(userId: string, weekNumber: number): Promise<ApiWeekDraft | null> {
  const db = useDb()
  const plan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
    columns: { id: true },
  })
  if (!plan) return null
  const row = await db.query.planWeekDrafts.findFirst({
    where: and(
      eq(schema.planWeekDrafts.planId, plan.id),
      eq(schema.planWeekDrafts.weekNumber, weekNumber),
      eq(schema.planWeekDrafts.status, 'draft'),
    ),
    orderBy: [desc(schema.planWeekDrafts.createdAt)],
  })
  return row ? toApiDraft(row) : null
}

export async function discardWeekDraft(userId: string, draftId: number): Promise<void> {
  const res = await useDb()
    .update(schema.planWeekDrafts)
    .set({ status: 'discarded' })
    .where(
      and(eq(schema.planWeekDrafts.id, draftId), eq(schema.planWeekDrafts.userId, userId), eq(schema.planWeekDrafts.status, 'draft')),
    )
    .returning({ id: schema.planWeekDrafts.id })
  if (!res.length) throw createError({ statusCode: 404, statusMessage: 'Draft not found.' })
}

export type AcceptResult = {
  draft: ApiWeekDraft
  created: Array<{ id: number; sessionKey: string; title: string; date: string }>
  replaced: number
  kept: string[]
  pushed: Array<{ sessionKey: string; ok: boolean; message: string | null }>
  warnings: string[]
}

export async function acceptWeekDraft(userId: string, draftId: number, opts: { push: boolean }): Promise<AcceptResult> {
  const db = useDb()
  const draft = await db.query.planWeekDrafts.findFirst({
    where: and(eq(schema.planWeekDrafts.id, draftId), eq(schema.planWeekDrafts.userId, userId)),
  })
  if (!draft) throw createError({ statusCode: 404, statusMessage: 'Draft not found.' })
  if (draft.status !== 'draft') throw createError({ statusCode: 409, statusMessage: `This draft was already ${draft.status}.` })
  const plan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
  })
  if (!plan || plan.id !== draft.planId) {
    throw createError({ statusCode: 409, statusMessage: 'The draft belongs to a plan that is no longer active.' })
  }

  const settings = await getWorkoutSettings(userId)
  const sessions = draft.sessions as unknown as WeekDraftSession[]
  const week = draft.weekNumber

  const targetFor = (s: WeekDraftSession): SessionTarget => {
    if (s.target) return s.target
    const sport = workoutSportFor(s.type)
    if (!s.workoutText || !sport) return {}
    const doc = parseWorkout(s.workoutText, { sport, zoneCounts: settings.zoneCounts[sport] }).doc
    const blocks = workoutToBlocks(resolveWorkout(doc, sport, settings.settings[sport]))
    return { workoutText: s.workoutText, ...(blocks.length ? { structure: { blocks } } : {}) }
  }

  if ((draft.summary as unknown as WeekDraftSummary).kind === 'edit') {
    return acceptEdit(userId, plan.id, draft, sessions, targetFor, opts)
  }

  const result = await db.transaction(async (tx) => {
    // One connection inside a transaction: queries run one after another.
    const rows = await tx.query.planSessions.findMany({
      where: and(eq(schema.planSessions.planId, plan.id), eq(schema.planSessions.weekNumber, week)),
    })
    const overrides = await tx.query.customWorkouts.findMany({
      where: and(eq(schema.customWorkouts.planId, plan.id), eq(schema.customWorkouts.weekNumber, week)),
    })
    const moves = await tx.query.sessionScheduleOverrides.findMany({
      where: and(eq(schema.sessionScheduleOverrides.planId, plan.id), eq(schema.sessionScheduleOverrides.weekNumber, week)),
    })
    const logs = await tx.query.sessionLogs.findMany({
      where: and(eq(schema.sessionLogs.planId, plan.id), eq(schema.sessionLogs.weekNumber, week)),
    })
    const logged = new Set(logs.filter((l) => l.completed || l.skipped).map((l) => l.sessionKey))
    const usedKeys = new Set(rows.map((r) => r.sessionKey))

    const replacedKeys: string[] = []
    const kept: string[] = []
    for (const s of mergePlanSessions(rows, overrides, moves)) {
      if (logged.has(s.sessionKey)) {
        kept.push(s.title)
        continue
      }
      replacedKeys.push(s.sessionKey)
      if (s.source === 'custom') {
        await tx.delete(schema.planSessions).where(eq(schema.planSessions.id, s.id))
      } else {
        const prev = overrides.find((o) => o.sessionKey === s.sessionKey)?.payload ?? {}
        await tx
          .insert(schema.customWorkouts)
          .values({ planId: plan.id, sessionKey: s.sessionKey, weekNumber: week, payload: { ...prev, deleted: true } })
          .onConflictDoUpdate({
            target: [schema.customWorkouts.planId, schema.customWorkouts.sessionKey, schema.customWorkouts.weekNumber],
            set: { payload: { ...prev, deleted: true }, updatedAt: new Date() },
          })
      }
    }

    const values = sessions.map((s) => {
      let key = s.sessionKey
      for (let n = 2; usedKeys.has(key); n++) key = `${s.sessionKey}_${n}`
      usedKeys.add(key)
      return {
        planId: plan.id,
        weekNumber: week,
        dayOfWeek: s.dayOfWeek,
        sessionKey: key,
        type: s.type,
        title: s.title,
        description: s.description,
        durationMin: s.durationMin,
        target: targetFor(s) as Record<string, unknown>,
        scheduledDate: s.date,
        source: 'plan' as const,
      }
    })
    const created = values.length
      ? await tx.insert(schema.planSessions).values(values).returning({
          id: schema.planSessions.id,
          sessionKey: schema.planSessions.sessionKey,
          title: schema.planSessions.title,
          date: schema.planSessions.scheduledDate,
          type: schema.planSessions.type,
        })
      : []

    await tx
      .update(schema.planWeekDrafts)
      .set({ status: 'discarded' })
      .where(
        and(
          eq(schema.planWeekDrafts.planId, plan.id),
          eq(schema.planWeekDrafts.weekNumber, week),
          eq(schema.planWeekDrafts.status, 'draft'),
        ),
      )
    const [accepted] = await tx
      .update(schema.planWeekDrafts)
      .set({ status: 'accepted', acceptedAt: new Date() })
      .where(eq(schema.planWeekDrafts.id, draft.id))
      .returning()
    return { created, replacedKeys, kept, accepted: accepted! }
  })

  const warnings: string[] = []
  for (const key of result.replacedKeys) {
    const w = await removePushedSession(userId, plan.id, week, key)
    if (w) warnings.push(w)
  }

  const pushed: AcceptResult['pushed'] = []
  if (opts.push) {
    for (const s of result.created) {
      if (s.type === 'rest') continue
      try {
        await pushPlanSession(userId, s.id)
        pushed.push({ sessionKey: s.sessionKey, ok: true, message: null })
      } catch (err) {
        const message = err instanceof WorkoutPushError || err instanceof Error ? err.message : String(err)
        pushed.push({ sessionKey: s.sessionKey, ok: false, message })
        // No intervals connection: every push would fail the same way.
        if (err instanceof WorkoutPushError && /not connected/i.test(message)) break
      }
    }
  }

  return {
    draft: toApiDraft(result.accepted),
    created: result.created.map(({ id, sessionKey, title, date }) => ({ id, sessionKey, title, date })),
    replaced: result.replacedKeys.length,
    kept: result.kept,
    pushed,
    warnings,
  }
}

/**
 * A session change: edit the session in place, keeping its key so a push
 * updates the same intervals.icu event. AI rows get a custom_workouts
 * override (+ a schedule move when the date changed); custom rows are
 * updated directly.
 */
async function acceptEdit(
  userId: string,
  planId: number,
  draft: typeof schema.planWeekDrafts.$inferSelect,
  sessions: WeekDraftSession[],
  targetFor: (s: WeekDraftSession) => SessionTarget,
  opts: { push: boolean },
): Promise<AcceptResult> {
  const db = useDb()
  const week = draft.weekNumber
  const result = await db.transaction(async (tx) => {
    const edited: AcceptResult['created'] = []
    for (const s of sessions) {
      if (!s.replacesKey) continue
      const row = await tx.query.planSessions.findFirst({
        where: and(
          eq(schema.planSessions.planId, planId),
          eq(schema.planSessions.weekNumber, week),
          eq(schema.planSessions.sessionKey, s.replacesKey),
        ),
      })
      if (!row) throw createError({ statusCode: 409, statusMessage: `“${s.title}” is no longer in the plan.` })
      const payload = { type: s.type, title: s.title, description: s.description, durationMin: s.durationMin, target: targetFor(s) }
      if (row.source === 'custom') {
        await tx
          .update(schema.planSessions)
          .set({ ...payload, target: payload.target as Record<string, unknown>, scheduledDate: s.date, dayOfWeek: s.dayOfWeek })
          .where(eq(schema.planSessions.id, row.id))
      } else {
        const prev = await tx.query.customWorkouts.findFirst({
          where: and(
            eq(schema.customWorkouts.planId, planId),
            eq(schema.customWorkouts.sessionKey, row.sessionKey),
            eq(schema.customWorkouts.weekNumber, week),
          ),
        })
        // An edit revives a soft-deleted session.
        const next: Record<string, unknown> = { ...(prev?.payload ?? {}), ...payload }
        delete next.deleted
        await tx
          .insert(schema.customWorkouts)
          .values({ planId, sessionKey: row.sessionKey, weekNumber: week, payload: next })
          .onConflictDoUpdate({
            target: [schema.customWorkouts.planId, schema.customWorkouts.sessionKey, schema.customWorkouts.weekNumber],
            set: { payload: next, updatedAt: new Date() },
          })
        if (s.date !== row.scheduledDate) {
          await tx
            .insert(schema.sessionScheduleOverrides)
            .values({ planId, sessionKey: row.sessionKey, weekNumber: week, newDate: s.date })
            .onConflictDoUpdate({
              target: [schema.sessionScheduleOverrides.planId, schema.sessionScheduleOverrides.sessionKey, schema.sessionScheduleOverrides.weekNumber],
              set: { newDate: s.date, updatedAt: new Date() },
            })
        }
      }
      edited.push({ id: row.id, sessionKey: row.sessionKey, title: s.title, date: s.date })
    }
    const [accepted] = await tx
      .update(schema.planWeekDrafts)
      .set({ status: 'accepted', acceptedAt: new Date() })
      .where(eq(schema.planWeekDrafts.id, draft.id))
      .returning()
    return { edited, accepted: accepted! }
  })

  const pushed: AcceptResult['pushed'] = []
  if (opts.push) {
    for (const s of result.edited) {
      try {
        await pushPlanSession(userId, s.id)
        pushed.push({ sessionKey: s.sessionKey, ok: true, message: null })
      } catch (err) {
        pushed.push({ sessionKey: s.sessionKey, ok: false, message: err instanceof Error ? err.message : String(err) })
      }
    }
  }
  return { draft: toApiDraft(result.accepted), created: result.edited, replaced: result.edited.length, kept: [], pushed, warnings: [] }
}

/* ───────────────────────── draft writer (coach tools) ───────────────────────── */

/** The DraftWriter the draft tools use (MCP / in-app agent), scoped to one athlete's active plan. */
export function createDraftWriter(userId: string): DraftWriter {
  const db = useDb()
  return {
    async weekContext(date) {
      const plan = await db.query.trainingPlans.findFirst({
        where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
      })
      if (!plan) return { error: 'The athlete has no active plan in the app.' }
      const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${plan.startDate}T00:00:00Z`)) / 86_400_000)
      const weekNumber = Math.floor(days / 7) + 1
      if (days < 0 || weekNumber > plan.weeksCount) {
        return { error: `${date} is outside the plan (${plan.startDate}, ${plan.weeksCount} weeks).` }
      }
      const weekOf = addDaysIso(plan.startDate, (weekNumber - 1) * 7)
      const [weekRow, rows, overrides, moves] = await Promise.all([
        db.query.planWeeks.findFirst({
          where: and(eq(schema.planWeeks.planId, plan.id), eq(schema.planWeeks.weekNumber, weekNumber)),
        }),
        db.query.planSessions.findMany({
          where: and(eq(schema.planSessions.planId, plan.id), eq(schema.planSessions.weekNumber, weekNumber)),
        }),
        db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, plan.id) }),
        db.query.sessionScheduleOverrides.findMany({ where: eq(schema.sessionScheduleOverrides.planId, plan.id) }),
      ])
      const meta = plan.generationMeta ?? {}
      const fixed = (Array.isArray(meta.pendingTests) ? (meta.pendingTests as PlanSessionAi[]) : []).filter(
        (t) => t.weekNumber === weekNumber,
      )
      return {
        planId: plan.id,
        weekNumber,
        weekOf,
        targetMinutes: weekRow?.targetLoad ?? null,
        fixed,
        existing: mergePlanSessions(rows, overrides, moves).map((s) => ({
          sessionKey: s.sessionKey,
          date: s.scheduledDate,
          type: s.type,
          title: s.title,
          durationMin: s.durationMin,
          workoutText: typeof s.target.workoutText === 'string' ? s.target.workoutText : null,
        })),
      }
    },
    async save(d) {
      const row = await saveDraft({ ...d, userId, source: 'coach', model: null })
      return { id: row.id }
    },
  }
}
