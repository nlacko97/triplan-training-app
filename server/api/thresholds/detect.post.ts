import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { runDetection } from '../../services/thresholds/detect'
import type { ThresholdSuggestionRow } from '../../db/schema/thresholds'

/** Recompute thresholds now and return the resulting pending suggestions. */
export default defineEventHandler(
  async (event): Promise<{ suggestions: ThresholdSuggestionRow[]; connected: boolean }> => {
    const user = requireAuth(event)
    const result = await runDetection(user.id)
    const T = schema.thresholdSuggestions
    const suggestions = await useDb()
      .select()
      .from(T)
      .where(and(eq(T.userId, user.id), eq(T.status, 'pending')))
    return { suggestions, connected: result.connected }
  },
)
