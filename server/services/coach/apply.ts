import { and, eq, like, desc } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { addDays, isoDate, parseISO } from '../plan/date'
import type {
  ActionPreview,
  CoachAction,
  PreviewSessionSnapshot,
} from '~~/shared/schemas/coach'
import type { PlanSessionType, SessionTarget } from '~~/shared/schemas/plan'
import { buildCoachContext } from './context'
import type { PlanSlice, PlanSliceSession } from './types'

/**
 * Apply engine — turns a validated, policy-approved action into the right
 * combination of `plan_sessions`, `custom_workouts`, and
 * `session_schedule_overrides` writes. Records the before/after snapshot on
 * the coach_actions row so revert is a deterministic restore.
 *
 * Brick consistency is enforced here, not at the model layer: if `target.bike`
 * or `target.run` are present in the new payload, `durationMin` is rewritten
 * as the sum. v2 left this to the model and it drifted regularly.
 */

export type AppliedChange = {
  sessionId: number | null
  before: PreviewSessionSnapshot | null
  after: PreviewSessionSnapshot | null
}

/* ─────────────────────────── Preview builder ──────────────────────────── */

/**
 * Build the preview for an action without touching the DB. Used at message
 * time so the UI can render diffs immediately, before the user clicks Apply.
 */
export function buildPreview(action: CoachAction, slice: PlanSlice): ActionPreview {
  if (action.type === 'add_session') {
    const week = slice.weeks.find((w) => w.weekNumber === action.weekNumber)
    const startIso = week?.weekStartDate ?? slice.startDate
    const scheduledDate = isoDate(addDays(parseISO(startIso), action.dayOfWeek - 1))
    const after: PreviewSessionSnapshot = {
      sessionId: null,
      weekNumber: action.weekNumber,
      dayOfWeek: action.dayOfWeek,
      scheduledDate,
      sessionKey: null,
      type: action.sessionType,
      title: action.title,
      description: action.description ?? null,
      durationMin: action.durationMin ?? null,
      target: (action.target ?? {}) as Record<string, unknown>,
      source: 'custom',
    }
    return {
      current: null,
      proposed: after,
      summary: `Add ${action.sessionType} "${action.title}" to week ${action.weekNumber}.`,
    }
  }

  const target = findSessionInSlice(slice, action.sessionId)
  if (!target) {
    return {
      current: null,
      proposed: null,
      summary: 'Target session not found.',
    }
  }
  const beforeSnap = sessionToSnapshot(target)

  if (action.type === 'delete_session') {
    return {
      current: beforeSnap,
      proposed: null,
      summary: `Delete "${target.title}" from week ${target.weekNumber}.`,
    }
  }

  if (action.type === 'reset_session') {
    return {
      current: beforeSnap,
      proposed: {
        ...beforeSnap,
        durationMin: target.baselineDurationMin ?? beforeSnap.durationMin,
      },
      summary: `Reset "${target.title}" to its original plan version.`,
    }
  }

  if (action.type === 'move_session') {
    const after = { ...beforeSnap, scheduledDate: action.newDate }
    return {
      current: beforeSnap,
      proposed: after,
      summary: `Move "${target.title}" to ${action.newDate}.`,
    }
  }

  // update_session
  const c = action.changes
  const proposedType: PlanSessionType = c.type ?? target.type
  const proposed: PreviewSessionSnapshot = {
    ...beforeSnap,
    type: proposedType,
    title: c.title ?? target.title,
    description: 'description' in c ? (c.description ?? null) : target.description,
    durationMin: 'durationMin' in c ? (c.durationMin ?? null) : target.durationMin,
    target: c.target ? (c.target as Record<string, unknown>) : beforeSnap.target,
  }
  const summary = summarizeUpdate(target, proposed)
  return { current: beforeSnap, proposed, summary }
}

function summarizeUpdate(before: PlanSliceSession, after: PreviewSessionSnapshot): string {
  const parts: string[] = []
  if (after.title !== before.title) parts.push(`title → "${after.title}"`)
  if (after.type !== before.type) parts.push(`type → ${after.type}`)
  if (after.durationMin !== before.durationMin) {
    parts.push(`duration ${before.durationMin ?? '—'}m → ${after.durationMin ?? '—'}m`)
  }
  return parts.length
    ? `Update "${before.title}": ${parts.join(', ')}.`
    : `Update "${before.title}".`
}

/* ─────────────────────────── Apply (writes) ───────────────────────────── */

/**
 * Apply a single action atomically and record the after-snapshot. Caller is
 * responsible for wrapping multi-action batches in a `db.transaction` if it
 * needs all-or-nothing semantics.
 *
 * Returns the resulting AppliedChange — the diff the UI displays in the
 * applied history.
 */
export async function applyAction(
  userId: string,
  planId: number,
  action: CoachAction,
): Promise<AppliedChange> {
  // Fresh context so we operate on current state, not a stale snapshot from
  // when the action was previewed.
  const ctx = await buildCoachContext(userId)
  if (!ctx) throw createError({ statusCode: 400, statusMessage: 'No active plan.' })
  const slice = ctx.slice
  if (slice.planId !== planId) {
    throw createError({ statusCode: 409, statusMessage: 'Plan changed since action was proposed.' })
  }

  if (action.type === 'add_session') return doAdd(planId, action, slice)
  if (action.type === 'delete_session') return doDelete(planId, action.sessionId, slice)
  if (action.type === 'reset_session') return doReset(planId, action.sessionId, slice)
  if (action.type === 'move_session') return doMove(planId, action, slice)
  if (action.type === 'update_session') return doUpdate(planId, action, slice)
  throw createError({ statusCode: 400, statusMessage: 'Unknown action type.' })
}

async function doAdd(
  planId: number,
  action: Extract<CoachAction, { type: 'add_session' }>,
  slice: PlanSlice,
): Promise<AppliedChange> {
  const db = useDb()
  // Mirror server/api/plan/sessions/custom.post.ts naming
  const existing = await db.query.planSessions.findMany({
    where: and(
      eq(schema.planSessions.planId, planId),
      eq(schema.planSessions.weekNumber, action.weekNumber),
      eq(schema.planSessions.dayOfWeek, action.dayOfWeek),
      like(schema.planSessions.sessionKey, 'custom_%'),
    ),
    orderBy: [desc(schema.planSessions.id)],
    columns: { sessionKey: true },
  })
  const usedSuffixes = new Set(
    existing.map((r) => r.sessionKey.split('_').pop()).filter(Boolean) as string[],
  )
  let n = 1
  while (usedSuffixes.has(String(n))) n++
  const sessionKey = `custom_w${action.weekNumber}_d${action.dayOfWeek}_${n}`
  const start = parseISO(slice.startDate)
  const scheduled = addDays(start, (action.weekNumber - 1) * 7 + (action.dayOfWeek - 1))

  const recomputed = enforceBrickConsistency({
    type: action.sessionType,
    target: (action.target ?? {}) as SessionTarget,
    durationMin: action.durationMin ?? null,
  })

  const [row] = await db
    .insert(schema.planSessions)
    .values({
      planId,
      weekNumber: action.weekNumber,
      dayOfWeek: action.dayOfWeek,
      sessionKey,
      type: action.sessionType,
      title: action.title,
      description: action.description ?? null,
      durationMin: recomputed.durationMin,
      target: recomputed.target as Record<string, unknown>,
      scheduledDate: isoDate(scheduled),
      source: 'custom',
    })
    .returning()
  if (!row) throw createError({ statusCode: 500, statusMessage: 'Failed to insert session.' })

  return {
    sessionId: row.id,
    before: null,
    after: {
      sessionId: row.id,
      weekNumber: row.weekNumber,
      dayOfWeek: row.dayOfWeek,
      scheduledDate: row.scheduledDate,
      sessionKey: row.sessionKey,
      type: row.type as PlanSessionType,
      title: row.title,
      description: row.description,
      durationMin: row.durationMin,
      target: (row.target ?? {}) as Record<string, unknown>,
      source: 'custom',
    },
  }
}

async function doDelete(
  planId: number,
  sessionId: number,
  slice: PlanSlice,
): Promise<AppliedChange> {
  const db = useDb()
  const target = findSessionInSlice(slice, sessionId)
  if (!target) throw createError({ statusCode: 404, statusMessage: 'Session not found.' })
  const before = sessionToSnapshot(target)

  if (target.source === 'custom') {
    // Custom rows have no AI baseline to fall back on — hard-delete the row and
    // any logs tied to it.
    await db.delete(schema.planSessions).where(eq(schema.planSessions.id, sessionId))
    await db
      .delete(schema.sessionLogs)
      .where(
        and(
          eq(schema.sessionLogs.planId, planId),
          eq(schema.sessionLogs.sessionKey, target.sessionKey),
          eq(schema.sessionLogs.weekNumber, target.weekNumber),
        ),
      )
    return { sessionId, before, after: null }
  }

  // Plan-generated rows are soft-deleted via a `deleted` flag on the override
  // payload. The AI baseline row stays intact so revert just drops the flag,
  // and both read paths filter the session out while the flag is set. We keep
  // any sibling override fields so a later un-delete (revert) restores them.
  const existing = await getOverridePayload(db, planId, target)
  const payload = { ...existing, deleted: true }
  await upsertOverride(db, planId, target, payload)
  return { sessionId, before, after: null }
}

async function doReset(
  planId: number,
  sessionId: number,
  slice: PlanSlice,
): Promise<AppliedChange> {
  const db = useDb()
  const target = findSessionInSlice(slice, sessionId)
  if (!target) throw createError({ statusCode: 404, statusMessage: 'Session not found.' })
  if (target.source !== 'plan') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Only plan-generated sessions can be reset.',
    })
  }
  const before = sessionToSnapshot(target)
  await db
    .delete(schema.customWorkouts)
    .where(
      and(
        eq(schema.customWorkouts.planId, planId),
        eq(schema.customWorkouts.sessionKey, target.sessionKey),
        eq(schema.customWorkouts.weekNumber, target.weekNumber),
      ),
    )
  await db
    .delete(schema.sessionScheduleOverrides)
    .where(
      and(
        eq(schema.sessionScheduleOverrides.planId, planId),
        eq(schema.sessionScheduleOverrides.sessionKey, target.sessionKey),
        eq(schema.sessionScheduleOverrides.weekNumber, target.weekNumber),
      ),
    )
  // Reload to get the post-reset state for after-snapshot
  const refreshed = await buildCoachContext_internal(planId)
  const after = refreshed
    ? sessionToSnapshot(findSessionInSlice(refreshed, sessionId) ?? target)
    : sessionToSnapshot(target)
  return { sessionId, before, after }
}

async function doMove(
  planId: number,
  action: Extract<CoachAction, { type: 'move_session' }>,
  slice: PlanSlice,
): Promise<AppliedChange> {
  const db = useDb()
  const target = findSessionInSlice(slice, action.sessionId)
  if (!target) throw createError({ statusCode: 404, statusMessage: 'Session not found.' })
  const before = sessionToSnapshot(target)

  if (target.source === 'custom') {
    const d = parseISO(action.newDate)
    const js = d.getUTCDay()
    const dow = js === 0 ? 7 : js
    await db
      .update(schema.planSessions)
      .set({ scheduledDate: action.newDate, dayOfWeek: dow })
      .where(eq(schema.planSessions.id, target.id))
  } else {
    // plan source — upsert into session_schedule_overrides
    await db
      .insert(schema.sessionScheduleOverrides)
      .values({
        planId,
        sessionKey: target.sessionKey,
        weekNumber: target.weekNumber,
        newDate: action.newDate,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          schema.sessionScheduleOverrides.planId,
          schema.sessionScheduleOverrides.sessionKey,
          schema.sessionScheduleOverrides.weekNumber,
        ],
        set: { newDate: action.newDate, updatedAt: new Date() },
      })
  }
  const after: PreviewSessionSnapshot = { ...before, scheduledDate: action.newDate }
  return { sessionId: target.id, before, after }
}

async function doUpdate(
  planId: number,
  action: Extract<CoachAction, { type: 'update_session' }>,
  slice: PlanSlice,
): Promise<AppliedChange> {
  const db = useDb()
  const target = findSessionInSlice(slice, action.sessionId)
  if (!target) throw createError({ statusCode: 404, statusMessage: 'Session not found.' })
  const before = sessionToSnapshot(target)

  const merged = {
    type: action.changes.type ?? target.type,
    title: action.changes.title ?? target.title,
    description:
      'description' in action.changes ? (action.changes.description ?? null) : target.description,
    durationMin:
      'durationMin' in action.changes ? (action.changes.durationMin ?? null) : target.durationMin,
    target: (action.changes.target ?? target.target) as SessionTarget,
  }
  const enforced = enforceBrickConsistency({
    type: merged.type,
    target: merged.target,
    durationMin: merged.durationMin,
  })

  if (target.source === 'custom') {
    await db
      .update(schema.planSessions)
      .set({
        type: enforced.type,
        title: merged.title,
        description: merged.description,
        durationMin: enforced.durationMin,
        target: enforced.target as Record<string, unknown>,
      })
      .where(eq(schema.planSessions.id, target.id))
  } else {
    // Merge onto the existing override — the row holds the full set of
    // overridden fields, so a second edit must NOT drop fields a prior edit set
    // (e.g. change title, then later change description). Only the fields named
    // in this turn's `changes` are touched.
    const existing = await getOverridePayload(db, planId, target)
    const payload: Record<string, unknown> = { ...existing }
    if (action.changes.type) payload.type = enforced.type
    if (action.changes.title) payload.title = merged.title
    if ('description' in action.changes) payload.description = merged.description
    if ('durationMin' in action.changes) payload.durationMin = enforced.durationMin
    if (action.changes.target) payload.target = enforced.target

    await upsertOverride(db, planId, target, payload)
  }
  const after: PreviewSessionSnapshot = {
    ...before,
    type: enforced.type,
    title: merged.title,
    description: merged.description,
    durationMin: enforced.durationMin,
    target: enforced.target as Record<string, unknown>,
  }
  return { sessionId: target.id, before, after }
}

/* ─────────────────────────── Revert ───────────────────────────────────── */

/**
 * Restore the before-snapshot. Strategy:
 *   - add_session  → delete the row we created
 *   - delete_session → re-insert the row (note: id will differ; callers
 *     should not rely on stable id after revert)
 *   - reset_session → no clean revert (we'd need to recreate the prior
 *     custom_workouts row; we store the override payload in
 *     coach_actions.beforeSnapshot for exactly this reason)
 *   - move_session → re-apply original scheduledDate via the same write path
 *   - update_session → re-apply original fields via same write path
 */
export async function revertAction(
  userId: string,
  planId: number,
  action: CoachAction,
  before: PreviewSessionSnapshot | null,
  after: PreviewSessionSnapshot | null,
): Promise<void> {
  const db = useDb()

  // add_session — undo by deleting the row created.
  if (action.type === 'add_session') {
    if (after?.sessionId) {
      await db.delete(schema.planSessions).where(eq(schema.planSessions.id, after.sessionId))
    }
    return
  }

  // delete_session — undo the removal.
  if (action.type === 'delete_session') {
    if (!before) return
    if (before.source === 'custom') {
      // Custom rows were hard-deleted — re-insert (id will differ).
      await db.insert(schema.planSessions).values({
        planId,
        weekNumber: before.weekNumber,
        dayOfWeek: before.dayOfWeek,
        sessionKey: before.sessionKey ?? `custom_revert_${Date.now()}`,
        type: before.type,
        title: before.title,
        description: before.description,
        durationMin: before.durationMin,
        target: before.target,
        scheduledDate: before.scheduledDate,
        source: before.source,
      })
      return
    }
    // Plan rows were soft-deleted — clear the `deleted` flag. If that leaves an
    // empty override, drop the row entirely; otherwise keep the sibling fields.
    if (!before.sessionKey) return
    const ref = { sessionKey: before.sessionKey, weekNumber: before.weekNumber }
    const rest = { ...(await getOverridePayload(db, planId, ref)) }
    delete rest.deleted
    if (Object.keys(rest).length === 0) {
      await db
        .delete(schema.customWorkouts)
        .where(
          and(
            eq(schema.customWorkouts.planId, planId),
            eq(schema.customWorkouts.sessionKey, ref.sessionKey),
            eq(schema.customWorkouts.weekNumber, ref.weekNumber),
          ),
        )
    } else {
      await upsertOverride(db, planId, ref, rest)
    }
    return
  }

  // move_session — restore prior scheduledDate.
  if (action.type === 'move_session') {
    if (!before) return
    const target = findSessionInDb(db, planId, action.sessionId)
    const row = await target
    if (!row) return
    if (row.source === 'custom') {
      await db
        .update(schema.planSessions)
        .set({ scheduledDate: before.scheduledDate, dayOfWeek: before.dayOfWeek })
        .where(eq(schema.planSessions.id, action.sessionId))
    } else {
      // If before is the AI baseline date, drop the override; else upsert.
      if (before.scheduledDate === row.scheduledDate) {
        await db
          .delete(schema.sessionScheduleOverrides)
          .where(
            and(
              eq(schema.sessionScheduleOverrides.planId, planId),
              eq(schema.sessionScheduleOverrides.sessionKey, row.sessionKey),
              eq(schema.sessionScheduleOverrides.weekNumber, row.weekNumber),
            ),
          )
      } else {
        await db
          .insert(schema.sessionScheduleOverrides)
          .values({
            planId,
            sessionKey: row.sessionKey,
            weekNumber: row.weekNumber,
            newDate: before.scheduledDate,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [
              schema.sessionScheduleOverrides.planId,
              schema.sessionScheduleOverrides.sessionKey,
              schema.sessionScheduleOverrides.weekNumber,
            ],
            set: { newDate: before.scheduledDate, updatedAt: new Date() },
          })
      }
    }
    return
  }

  // update_session — re-apply prior fields (mirror doUpdate but with `before`).
  if (action.type === 'update_session') {
    if (!before) return
    const target = await findSessionInDb(db, planId, action.sessionId)
    if (!target) return
    if (target.source === 'custom') {
      await db
        .update(schema.planSessions)
        .set({
          type: before.type,
          title: before.title,
          description: before.description,
          durationMin: before.durationMin,
          target: before.target,
        })
        .where(eq(schema.planSessions.id, action.sessionId))
    } else {
      // Plan-source revert → if before == AI baseline, drop the override.
      const baselineMatches =
        before.type === target.type &&
        before.title === target.title &&
        before.description === target.description &&
        before.durationMin === target.durationMin
      if (baselineMatches) {
        await db
          .delete(schema.customWorkouts)
          .where(
            and(
              eq(schema.customWorkouts.planId, planId),
              eq(schema.customWorkouts.sessionKey, target.sessionKey),
              eq(schema.customWorkouts.weekNumber, target.weekNumber),
            ),
          )
      } else {
        const payload = {
          type: before.type,
          title: before.title,
          description: before.description,
          durationMin: before.durationMin,
          target: before.target,
        }
        await db
          .insert(schema.customWorkouts)
          .values({
            planId,
            sessionKey: target.sessionKey,
            weekNumber: target.weekNumber,
            payload,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [
              schema.customWorkouts.planId,
              schema.customWorkouts.sessionKey,
              schema.customWorkouts.weekNumber,
            ],
            set: { payload, updatedAt: new Date() },
          })
      }
    }
    return
  }

  if (action.type === 'reset_session') {
    // Best-effort: re-apply the override that the reset cleared. The override
    // payload is captured in the action's payload at apply time via the `before`
    // snapshot; if it differs from baseline, restore it.
    if (!before) return
    const target = await findSessionInDb(db, planId, action.sessionId)
    if (!target) return
    const baselineMatches =
      before.type === target.type &&
      before.title === target.title &&
      before.description === target.description &&
      before.durationMin === target.durationMin
    if (!baselineMatches) {
      const payload = {
        type: before.type,
        title: before.title,
        description: before.description,
        durationMin: before.durationMin,
        target: before.target,
      }
      await db
        .insert(schema.customWorkouts)
        .values({
          planId,
          sessionKey: target.sessionKey,
          weekNumber: target.weekNumber,
          payload,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [
            schema.customWorkouts.planId,
            schema.customWorkouts.sessionKey,
            schema.customWorkouts.weekNumber,
          ],
          set: { payload, updatedAt: new Date() },
        })
    }
    if (before.scheduledDate !== target.scheduledDate) {
      await db
        .insert(schema.sessionScheduleOverrides)
        .values({
          planId,
          sessionKey: target.sessionKey,
          weekNumber: target.weekNumber,
          newDate: before.scheduledDate,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [
            schema.sessionScheduleOverrides.planId,
            schema.sessionScheduleOverrides.sessionKey,
            schema.sessionScheduleOverrides.weekNumber,
          ],
          set: { newDate: before.scheduledDate, updatedAt: new Date() },
        })
    }
  }
}

/* ─────────────────────────── Brick consistency ────────────────────────── */

export function enforceBrickConsistency<
  T extends { type: PlanSessionType; target: SessionTarget; durationMin: number | null },
>(input: T): T {
  if (input.type !== 'brick') return input
  // SessionTarget doesn't formally model bike/run, but the AI can include them
  // — pull anything numeric out, sum, and rewrite durationMin if both present.
  const t = input.target as SessionTarget & {
    bike?: { duration?: number; pace?: string; power?: string } | null
    run?: { duration?: number; pace?: string; power?: string } | null
  }
  const bikeMin = Number(t.bike?.duration)
  const runMin = Number(t.run?.duration)
  if (Number.isFinite(bikeMin) && Number.isFinite(runMin)) {
    return { ...input, durationMin: bikeMin + runMin }
  }
  return input
}

/* ─────────────────────────── Helpers ──────────────────────────────────── */

/** Read the current custom_workouts override payload for a plan session, or an
 *  empty object if none exists. Lets callers merge rather than clobber. */
async function getOverridePayload(
  db: ReturnType<typeof useDb>,
  planId: number,
  ref: { sessionKey: string; weekNumber: number },
): Promise<Record<string, unknown>> {
  const row = await db.query.customWorkouts.findFirst({
    where: and(
      eq(schema.customWorkouts.planId, planId),
      eq(schema.customWorkouts.sessionKey, ref.sessionKey),
      eq(schema.customWorkouts.weekNumber, ref.weekNumber),
    ),
  })
  return (row?.payload ?? {}) as Record<string, unknown>
}

/** Upsert the override payload keyed by (planId, sessionKey, weekNumber). */
async function upsertOverride(
  db: ReturnType<typeof useDb>,
  planId: number,
  ref: { sessionKey: string; weekNumber: number },
  payload: Record<string, unknown>,
): Promise<void> {
  await db
    .insert(schema.customWorkouts)
    .values({
      planId,
      sessionKey: ref.sessionKey,
      weekNumber: ref.weekNumber,
      payload,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [
        schema.customWorkouts.planId,
        schema.customWorkouts.sessionKey,
        schema.customWorkouts.weekNumber,
      ],
      set: { payload, updatedAt: new Date() },
    })
}

function findSessionInSlice(slice: PlanSlice, sessionId: number): PlanSliceSession | null {
  for (const w of slice.weeks) {
    const hit = w.sessions.find((s) => s.id === sessionId)
    if (hit) return hit
  }
  return null
}

function sessionToSnapshot(s: PlanSliceSession): PreviewSessionSnapshot {
  return {
    sessionId: s.id,
    weekNumber: s.weekNumber,
    dayOfWeek: s.dayOfWeek,
    scheduledDate: s.scheduledDate,
    sessionKey: s.sessionKey,
    type: s.type,
    title: s.title,
    description: s.description,
    durationMin: s.durationMin,
    target: s.target as Record<string, unknown>,
    source: s.source,
  }
}

async function findSessionInDb(db: ReturnType<typeof useDb>, planId: number, sessionId: number) {
  const row = await db.query.planSessions.findFirst({
    where: and(eq(schema.planSessions.id, sessionId), eq(schema.planSessions.planId, planId)),
  })
  return row ?? null
}

/** Internal shortcut used by doReset to re-derive the slice after the override
 *  has been cleared, without re-fetching the user record. */
async function buildCoachContext_internal(planId: number): Promise<PlanSlice | null> {
  const db = useDb()
  const plan = await db.query.trainingPlans.findFirst({
    where: eq(schema.trainingPlans.id, planId),
    columns: { userId: true },
  })
  if (!plan) return null
  const result = await buildCoachContext(plan.userId)
  return result?.slice ?? null
}
