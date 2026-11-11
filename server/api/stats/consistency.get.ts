import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { loadConsistency } from '../../services/stats/consistency'

/** Consistency card data for the Fitness page (heatmap, streaks, rhythm, plan completion). Owner-only. */
const query = z.object({ days: z.coerce.number().int().min(28).max(365).optional() })

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = query.safeParse(getQuery(event))
  return loadConsistency(user.id, parsed.success ? (parsed.data.days ?? 84) : 84)
})
