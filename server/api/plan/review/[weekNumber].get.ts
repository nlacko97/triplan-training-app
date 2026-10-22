import { requireAuth } from '../../../utils/require-auth'
import {
  computeReviewLive,
  getStoredReview,
  loadPlanWeek,
  toDto,
} from '../../../services/review/service'
import type { WeeklyReviewDto, WeeklyReviewMetrics, ReviewFinding } from '../../../services/review/types'

/**
 * Weekly review for one plan week. `weekNumber` may be a number or `last`
 * (the most recent fully elapsed week). Completed weeks return the persisted
 * review when one exists (written by the Sunday task / POST /run); otherwise
 * the review is computed live and flagged `persisted: false`.
 */
export default defineEventHandler(async (event): Promise<{ review: WeeklyReviewDto | null }> => {
  const user = requireAuth(event)
  const raw = getRouterParam(event, 'weekNumber')
  const wn = raw === 'last' ? 'last_completed' : Number(raw)
  if (wn !== 'last_completed' && (!Number.isInteger(wn) || wn <= 0)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid week number' })
  }

  const data = await loadPlanWeek(user.id, wn)
  if (!data) return { review: null }

  const stored = await getStoredReview(user.id, data.plan.id, data.weekNumber)
  const metrics = stored?.metrics as unknown as WeeklyReviewMetrics | undefined
  if (stored && metrics?.complete) {
    return {
      review: toDto(
        { metrics, findings: stored.findings as unknown as ReviewFinding[] },
        { persisted: true, createdAt: stored.updatedAt },
      ),
    }
  }
  const review = await computeReviewLive(user.id, data)
  return { review: toDto(review, { persisted: false, createdAt: null }) }
})
