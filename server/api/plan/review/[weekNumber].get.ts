import { requireAuth } from '../../../utils/require-auth'
import {
  computeReviewLive,
  getStoredReview,
  loadPlanWeek,
  persistReview,
  reviewInputsChangedAt,
  toDto,
} from '../../../services/review/service'
import type { WeeklyReviewDto, WeeklyReviewMetrics, ReviewFinding } from '../../../services/review/types'

/**
 * Weekly review for one plan week. `weekNumber` may be a number or `last`
 * (the most recent fully elapsed week). Completed weeks return the persisted
 * review (written by the Sunday task / POST /run) while it is still current;
 * once a match, log, override or workout in the week changes after it was
 * written, the review is recomputed and stored again. Open weeks are computed
 * live and flagged `persisted: false`.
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
    const changedAt = await reviewInputsChangedAt(user.id, data.plan.id, data.weekNumber, data.weekStartDate, data.weekEndDate)
    if (!changedAt || changedAt <= stored.updatedAt) {
      return {
        review: toDto(
          { metrics, findings: stored.findings as unknown as ReviewFinding[] },
          { persisted: true, createdAt: stored.updatedAt },
        ),
      }
    }
  }
  const review = await computeReviewLive(user.id, data)
  if (stored && review.metrics.complete) {
    const createdAt = await persistReview(user.id, review, data.weekStartDate, 'on_demand')
    return { review: toDto(review, { persisted: true, createdAt }) }
  }
  return { review: toDto(review, { persisted: false, createdAt: null }) }
})
