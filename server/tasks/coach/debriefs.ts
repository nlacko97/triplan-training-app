import { processQueuedDebriefs } from '../../services/debrief/run'

/**
 * Nitro scheduled task. Sync already writes debriefs right after it stores new
 * activities; this picks up anything left queued (a crash, an OpenAI error).
 */
export default defineTask({
  meta: {
    name: 'coach:debriefs',
    description: 'Write post-activity debriefs still queued after sync',
  },
  async run() {
    const start = Date.now()
    const r = await processQueuedDebriefs({ limit: 50 })
    return { result: { ...r, durationMs: Date.now() - start } }
  },
})
