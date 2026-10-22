import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { loadHealthDays } from '../../services/health/load'
import { availability } from '../../services/health/days'
import type { HealthDaysResponse } from '../../../shared/health'

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const querySchema = z.object({ from: iso.optional(), to: iso.optional() })

/**
 * Day-by-day health records (newest first): wellness vitals joined with that
 * day's training load, sessions (intervals external ids), per-day readiness
 * and deltas vs the 7-day / 60-day baselines.
 */
export default defineEventHandler(async (event): Promise<HealthDaysResponse> => {
  const user = requireAuth(event)
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid query' })
  const { today, days } = await loadHealthDays(user.id)
  const from = parsed.data.from ?? days[0]?.date ?? today
  const to = parsed.data.to ?? today
  return {
    today,
    from,
    to,
    firstDate: days[0]?.date ?? null,
    available: availability(days),
    days: days.filter((d) => d.date >= from && d.date <= to).reverse(),
  }
})
