import { runScheduledSundayReplans } from '../../services/plan/sundayReplan'

/**
 * Nitro scheduled task. Hourly; for each athlete whose local time is Sunday
 * 18:00–23:59 it drafts next week from how last week went and emails them.
 * The draft waits on the Plan page; nothing is applied. Errors are isolated
 * per user. See docs/plans/sunday-replan.md.
 */
export default defineTask({
  meta: {
    name: 'plan:sunday-replan',
    description: 'Sunday evening: draft next week from last week and email the athlete',
  },
  async run() {
    const start = Date.now()
    const result = await runScheduledSundayReplans()
    return { result: { ...result, durationMs: Date.now() - start } }
  },
})
