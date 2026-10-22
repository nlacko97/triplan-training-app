import { runScheduledGarminSyncs } from '../../services/garmin/sync'

/**
 * Nitro scheduled task. Pulls Garmin Connect wellness + activities (Personal
 * API) for every connected user; errors are isolated per user.
 */
export default defineTask({
  meta: {
    name: 'sync:garmin',
    description: 'Pull Garmin Connect wellness + activities for all connected users',
  },
  async run() {
    const start = Date.now()
    const result = await runScheduledGarminSyncs()
    return { result: { ...result, durationMs: Date.now() - start } }
  },
})
