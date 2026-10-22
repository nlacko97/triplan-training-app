import { and, desc, eq } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import type { ThresholdSuggestionRow } from '../../db/schema/thresholds'

/** Pending threshold suggestions for the signed-in athlete. */
export default defineEventHandler(async (event): Promise<{ suggestions: ThresholdSuggestionRow[] }> => {
  const user = requireAuth(event)
  const T = schema.thresholdSuggestions
  const suggestions = await useDb()
    .select()
    .from(T)
    .where(and(eq(T.userId, user.id), eq(T.status, 'pending')))
    .orderBy(desc(T.createdAt))
  return { suggestions }
})
