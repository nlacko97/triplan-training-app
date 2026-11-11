import { and, eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { mergePlanSessions } from '../../utils/plan-merge'

/**
 * The active plan and its effective sessions (coach/UI overrides, soft
 * deletes and moves applied). Small helper for read-only surfaces that only
 * need dates, types and durations.
 */
export async function loadActivePlanSessions(userId: string) {
  const db = useDb()
  const plan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
  })
  if (!plan) return { plan: null, sessions: [] }
  const [rows, overrides, moves] = await Promise.all([
    db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, plan.id) }),
    db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, plan.id) }),
    db.query.sessionScheduleOverrides.findMany({ where: eq(schema.sessionScheduleOverrides.planId, plan.id) }),
  ])
  return { plan, sessions: mergePlanSessions(rows, overrides, moves) }
}
