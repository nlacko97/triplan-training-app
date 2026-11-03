import { runScheduledReconciliations } from '../../services/reconcile/run'

/**
 * Nitro scheduled reconciliation pass — runs the engine for every user with
 * a connected sync (intervals.icu or Garmin). The engine is deterministic and respects
 * manual locks, so re-running won't undo athlete decisions.
 */
export default defineTask({
  meta: {
    name: 'reconcile:run',
    description: 'Match planned sessions with synced workouts for all connected users',
  },
  async run() {
    const start = Date.now()
    const result = await runScheduledReconciliations()
    return {
      result: {
        ...result,
        durationMs: Date.now() - start,
      },
    }
  },
})
