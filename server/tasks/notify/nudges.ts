import { runScheduledNudges } from '../../services/notifications/nudges'

/**
 * Nitro scheduled task, every 15 minutes: push-only nudges (how did it feel,
 * new threshold, tomorrow's workout not on the watch, recovery dropped after
 * the brief) for athletes with a subscribed device. Quiet hours, the daily
 * cap and dedupe live in notify(); errors are isolated per user.
 */
export default defineTask({
  meta: {
    name: 'notify:nudges',
    description: 'Phone nudges: feel prompt, thresholds, watch check, readiness drop',
  },
  async run() {
    const start = Date.now()
    const result = await runScheduledNudges()
    return { result: { ...result, durationMs: Date.now() - start } }
  },
})
