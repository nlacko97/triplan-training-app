import { eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam, resolveActiveSession } from '../../../../utils/plan'
import { useDb, schema } from '../../../../db/client'
import { buildCoachContext } from '../../../../services/coach/context'
import {
  addDaysIso,
  daysBetween,
  evaluateMove,
  isoDayOfWeek,
  sumDurations,
  type RuleIssue,
} from '~~/shared/planRules'

/**
 * Reschedule a planned session to a new date (drag-to-reschedule on the week
 * board). Mirrors the coach's `move_session` apply path:
 *   - `source = 'plan'`  → upsert a session_schedule_overrides row (the active
 *     plan endpoint layers it over the AI payload; weekNumber is preserved).
 *   - `source = 'custom'` → update the plan_sessions row in place.
 *
 * Validation uses the same shared rules the board previews with
 * (shared/planRules.ts → `evaluateMove`):
 *   - `newDate` must fall within the plan's start/end dates      → 422
 *   - race week growing past its cap                             → 422
 *     `{ statusMessage: <joined reasons>, data: { reasons: string[], violations: RuleIssue[], warnings: string[] } }`
 *   - SOFT warnings never block; they're returned as `warnings` /
 *     `warningIssues`. Hard-day stacking (same day, consecutive days) is one:
 *     this is the athlete's own move, so it is saved and the warning names
 *     both sessions and days. The board shows those itself after the drop.
 *     (Coach-proposed changes still treat stacking as a violation: policy.ts.)
 *
 * Cross-week moves are allowed (the board's edge drop zones use them).
 */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export type MoveSessionResponse = {
  ok: true
  scheduledDate: string
  dayOfWeek: number
  /** Human-readable SOFT warnings (never block). */
  warnings: string[]
  warningIssues: RuleIssue[]
}

export default defineEventHandler(async (event): Promise<MoveSessionResponse> => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid session id' })

  const body = await readBody(event)
  const newDate = typeof body?.newDate === 'string' ? body.newDate : ''
  if (!ISO_DATE.test(newDate) || Number.isNaN(Date.parse(`${newDate}T00:00:00Z`))) {
    throw createError({ statusCode: 400, statusMessage: 'newDate must be a YYYY-MM-DD string' })
  }

  const resolved = await resolveActiveSession(user.id, id)
  if (!resolved) throw createError({ statusCode: 404, statusMessage: 'Session not found' })

  const db = useDb()
  const { session, planId } = resolved

  /* ─── validate against the merged plan view (overrides + prior moves) ─── */
  const ctx = await buildCoachContext(user.id)
  if (!ctx) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  const { slice } = ctx
  const allSessions = slice.weeks.flatMap((w) => w.sessions)
  if (!allSessions.some((s) => s.id === session.id)) {
    // Soft-deleted plan session — nothing to move.
    throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  }

  const targetWeekNumber = Math.floor(daysBetween(slice.startDate, newDate) / 7) + 1
  const targetWeek = slice.weeks.find((w) => w.weekNumber === targetWeekNumber) ?? null
  const targetWeekStart = targetWeek?.weekStartDate ?? addDaysIso(slice.startDate, (targetWeekNumber - 1) * 7)
  const targetWeekEnd = addDaysIso(targetWeekStart, 6)
  const inTargetWeek = allSessions.filter(
    (s) => s.scheduledDate >= targetWeekStart && s.scheduledDate <= targetWeekEnd,
  )

  const evaluation = evaluateMove({
    sessions: allSessions,
    sessionId: session.id,
    newDate,
    targetWeekStart,
    planStartDate: slice.startDate,
    planEndDate: slice.endDate,
    isRaceWeek: targetWeek?.isRaceWeek ?? false,
    targetWeek: targetWeek
      ? {
          weekNumber: targetWeek.weekNumber,
          phase: targetWeek.phase,
          baselineMin: sumDurations(inTargetWeek),
        }
      : undefined,
    todayIso: ctx.todayIso,
  })

  if (!evaluation.ok) {
    throw createError({
      statusCode: 422,
      statusMessage: evaluation.hard.map((i) => i.message).join(' · '),
      data: {
        reasons: evaluation.hard.map((i) => i.message),
        violations: evaluation.hard,
        warnings: evaluation.soft.map((i) => i.message),
      },
    })
  }

  /* ─── persist ─── */
  const dayOfWeek = isoDayOfWeek(newDate)
  if (session.source === 'custom') {
    await db
      .update(schema.planSessions)
      .set({ scheduledDate: newDate, dayOfWeek })
      .where(eq(schema.planSessions.id, session.id))
  } else {
    await db
      .insert(schema.sessionScheduleOverrides)
      .values({
        planId,
        sessionKey: session.sessionKey,
        weekNumber: session.weekNumber,
        newDate,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          schema.sessionScheduleOverrides.planId,
          schema.sessionScheduleOverrides.sessionKey,
          schema.sessionScheduleOverrides.weekNumber,
        ],
        set: { newDate, updatedAt: new Date() },
      })
  }

  return { ok: true, scheduledDate: newDate, dayOfWeek, warnings: evaluation.soft.map((i) => i.message),
    warningIssues: evaluation.soft,
  }
})
