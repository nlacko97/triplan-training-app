import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { loadHealthDays } from '../../services/health/load'
import { computeTrends } from '../../services/health/trends'
import { computeInsights } from '../../services/health/insights'
import type { HealthInsightsResponse } from '../../../shared/health'

const querySchema = z.object({ range: z.enum(['90', '180', '365', 'all']).default('180') })

/** Trend panels (7/30/90/365-day windows) + ranked computed insights. */
export default defineEventHandler(async (event): Promise<HealthInsightsResponse> => {
  const user = requireAuth(event)
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid query' })
  const { range } = parsed.data
  const { today, days } = await loadHealthDays(user.id)
  const trends = computeTrends(days)
  const insights = computeInsights(days, { rangeDays: range === 'all' ? null : Number(range), trends })
  return { today, range, insights, trends }
})
