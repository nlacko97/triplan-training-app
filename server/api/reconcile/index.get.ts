import { and, asc, desc, eq } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { resolveActivePlanId } from '../../utils/plan'

/**
 * Read-only view of the current reconciliation state. Returns matches keyed by
 * session_key, tasks keyed by id, and a summary block the UI can render
 * without re-running the engine. Scoped to the active plan — session keys
 * recur across plans, so archived plans' rows would otherwise shadow/merge.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const db = useDb()
  const planId = await resolveActivePlanId(user.id)
  if (!planId) {
    return {
      matches: {},
      tasks: [],
      summary: {
        totalMatches: 0,
        autoMatched: 0,
        reviewRequired: 0,
        manualLocked: 0,
        unmatched: 0,
        openTasks: 0,
      },
    }
  }

  const [matchRows, taskRows] = await Promise.all([
    db.query.reconciliationMatches.findMany({
      where: and(
        eq(schema.reconciliationMatches.userId, user.id),
        eq(schema.reconciliationMatches.planId, planId),
      ),
      orderBy: [desc(schema.reconciliationMatches.updatedAt)],
    }),
    db.query.reconciliationTasks.findMany({
      where: and(
        eq(schema.reconciliationTasks.userId, user.id),
        eq(schema.reconciliationTasks.planId, planId),
        eq(schema.reconciliationTasks.status, 'open'),
      ),
      orderBy: [asc(schema.reconciliationTasks.createdAt)],
    }),
  ])

  const matches: Record<string, unknown> = {}
  for (const m of matchRows) {
    matches[m.sessionKey] = {
      sessionKey: m.sessionKey,
      weekNumber: m.weekNumber,
      status: m.status,
      confidence: m.confidence !== null ? m.confidence / 1000 : null,
      primaryWorkoutId: m.primaryWorkoutId,
      secondaryWorkoutId: m.secondaryWorkoutId,
      candidateWorkoutIds: m.candidateWorkoutIds ?? [],
      reasonCodes: m.reasonCodes ?? [],
      matchedAt: m.matchedAt ? m.matchedAt.toISOString() : null,
      updatedAt: m.updatedAt.toISOString(),
    }
  }

  const tasks = taskRows.map((t) => ({
    id: t.id,
    type: t.type,
    status: t.status,
    sessionKey: t.sessionKey,
    payload: t.payload ?? {},
    createdAt: t.createdAt.toISOString(),
    resolvedAt: t.resolvedAt ? t.resolvedAt.toISOString() : null,
  }))

  return {
    matches,
    tasks,
    summary: {
      totalMatches: matchRows.length,
      autoMatched: matchRows.filter((m) => m.status === 'matched_auto').length,
      reviewRequired: matchRows.filter((m) => m.status === 'matched_review').length,
      manualLocked: matchRows.filter((m) => m.status === 'manual_locked').length,
      unmatched: matchRows.filter((m) => m.status === 'unmatched').length,
      openTasks: tasks.length,
    },
  }
})
