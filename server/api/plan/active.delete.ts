import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'

/**
 * Archive the active plan. We don't delete — the user might want to look back at
 * what they trained from, and Phase 5's coach actions reference old plan rows.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const db = useDb()

  const updated = await db
    .update(schema.trainingPlans)
    .set({ status: 'archived' })
    .where(
      and(eq(schema.trainingPlans.userId, user.id), eq(schema.trainingPlans.status, 'active')),
    )
    .returning({ id: schema.trainingPlans.id })

  return { archived: updated.length }
})
