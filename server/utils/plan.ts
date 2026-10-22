import { and, eq, like } from 'drizzle-orm'
import { useDb, schema } from '../db/client'

/**
 * Resolve a plan_sessions row that belongs to the user's *active* plan. Throws
 * 404 if the id is missing, doesn't belong to the user, or belongs to an
 * archived plan — Phase 4 features only operate on the active plan.
 */
export async function resolveActiveSession(userId: string, sessionId: number) {
  const db = useDb()
  const row = await db
    .select({
      session: schema.planSessions,
      planId: schema.trainingPlans.id,
    })
    .from(schema.planSessions)
    .innerJoin(schema.trainingPlans, eq(schema.planSessions.planId, schema.trainingPlans.id))
    .where(
      and(
        eq(schema.planSessions.id, sessionId),
        eq(schema.trainingPlans.userId, userId),
        eq(schema.trainingPlans.status, 'active'),
      ),
    )
    .limit(1)

  const hit = row[0]
  if (!hit) return null
  return { session: hit.session, planId: hit.planId }
}

export async function resolveActivePlanId(userId: string): Promise<number | null> {
  const db = useDb()
  const row = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
    columns: { id: true },
  })
  return row?.id ?? null
}

export function parseIdParam(raw: string | undefined): number | null {
  if (!raw) return null
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) return null
  return n
}

/**
 * Next free custom session key for a week+day: `custom_w<week>_d<day>_<n>`.
 * Stable for logs and overrides, and never collides with AI keys (which are
 * descriptive English like `tue_bike_intervals`).
 */
export async function nextCustomSessionKey(planId: number, weekNumber: number, dayOfWeek: number): Promise<string> {
  const db = useDb()
  const existing = await db.query.planSessions.findMany({
    where: and(
      eq(schema.planSessions.planId, planId),
      eq(schema.planSessions.weekNumber, weekNumber),
      eq(schema.planSessions.dayOfWeek, dayOfWeek),
      like(schema.planSessions.sessionKey, 'custom_%'),
    ),
    columns: { sessionKey: true },
  })
  const used = new Set(existing.map((r) => r.sessionKey.split('_').pop()).filter(Boolean) as string[])
  let n = 1
  while (used.has(String(n))) n++
  return `custom_w${weekNumber}_d${dayOfWeek}_${n}`
}
