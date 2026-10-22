import { requireAuth } from '../../../utils/require-auth'
import { runWeeklyReview } from '../../../services/review/service'
import type { WeeklyReviewDto } from '../../../services/review/types'

/**
 * Compute and persist a weekly review on demand. Body: `{ weekNumber?: number }`
 * — defaults to the last completed week. Re-running upserts.
 */
export default defineEventHandler(async (event): Promise<{ review: WeeklyReviewDto }> => {
  const user = requireAuth(event)
  const body = ((await readBody(event).catch(() => null)) ?? {}) as { weekNumber?: unknown }
  let wn: number | 'last_completed' = 'last_completed'
  if (body.weekNumber !== undefined) {
    const n = Number(body.weekNumber)
    if (!Number.isInteger(n) || n <= 0) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid week number' })
    }
    wn = n
  }
  const review = await runWeeklyReview(user.id, wn, { source: 'on_demand' })
  if (!review) throw createError({ statusCode: 404, statusMessage: 'No such week in the active plan.' })
  return { review }
})
