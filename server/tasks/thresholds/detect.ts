import { connectedUserIds, runDetection } from '../../services/thresholds/detect'

/**
 * Nitro scheduled task. Recomputes threshold suggestions (FTP, run threshold
 * pace, CSS, LTHR) for every user with an intervals.icu connection. Per-user
 * errors are isolated so one bad config can't stop the run.
 */
export default defineTask({
  meta: {
    name: 'thresholds:detect',
    description: 'Detect FTP / CSS / run threshold / LTHR changes from recent training',
  },
  async run() {
    const start = Date.now()
    const users = await connectedUserIds()
    let created = 0
    let updated = 0
    let failed = 0
    for (const userId of users) {
      try {
        const r = await runDetection(userId)
        created += r.created
        updated += r.updated
      } catch (err) {
        failed++
        console.error(`[thresholds:detect] ${userId} failed`, err)
      }
    }
    return { result: { users: users.length, created, updated, failed, durationMs: Date.now() - start } }
  },
})
