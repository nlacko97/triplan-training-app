import { eq } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'

/**
 * Marks the user as having completed onboarding. Idempotent — re-completing
 * just refreshes the timestamp. Required to pass the onboarding gate.
 */
export default defineEventHandler(async (event): Promise<{ completedAt: string }> => {
  const user = requireAuth(event)
  const db = useDb()
  const now = new Date()
  await db
    .update(schema.user)
    .set({ onboardingCompletedAt: now, updatedAt: now })
    .where(eq(schema.user.id, user.id))
  return { completedAt: now.toISOString() }
})
