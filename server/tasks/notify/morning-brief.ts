import { runScheduledMorningBriefs } from '../../services/morningBrief/run'

/**
 * Nitro scheduled task, every 15 minutes. Each opted-in athlete gets one
 * morning brief per local day: as soon as last night's sleep has synced,
 * and no later than their chosen hour. Errors are isolated per user.
 */
export default defineTask({
  meta: {
    name: 'notify:morning-brief',
    description: "Email today's session, readiness, weather and one thing to watch",
  },
  async run() {
    const start = Date.now()
    const result = await runScheduledMorningBriefs()
    return { result: { ...result, durationMs: Date.now() - start } }
  },
})
