import { runScheduledSyncs } from '../../services/sync/sync'

/**
 * Nitro scheduled task. Pulls activities + wellness for every user with a
 * connected intervals.icu config. Errors are isolated per-user inside
 * `runScheduledSyncs`, so one bad config can't break the whole run.
 */
export default defineTask({
  meta: {
    name: 'sync:intervals-icu',
    description: 'Pull intervals.icu activities + wellness for all connected users',
  },
  async run() {
    const start = Date.now()
    const result = await runScheduledSyncs()
    return {
      result: {
        ...result,
        durationMs: Date.now() - start,
      },
    }
  },
})
