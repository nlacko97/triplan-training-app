import { runScheduledReviews } from '../../services/review/service'

/**
 * Nitro scheduled task. Reviews the week that just ended for every user with
 * an active plan and upserts `weekly_reviews`. Scheduled for Sunday evening
 * (Europe/Bucharest); on any other day it reviews the previous week. Errors
 * are isolated per user.
 */
export default defineTask({
  meta: {
    name: 'review:weekly',
    description: 'Compute and store the weekly plan review for all active plans',
  },
  async run() {
    const start = Date.now()
    const result = await runScheduledReviews()
    return { result: { ...result, durationMs: Date.now() - start } }
  },
})
