import { requireAuth } from '../../utils/require-auth'
import { runReconciliation } from '../../services/reconcile/run'

/**
 * Manual trigger — runs the reconciler for the calling user. Useful for the
 * "refresh" button next to the review queue and for testing. The scheduled
 * task and the post-sync hook also call into `runReconciliation` directly.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const result = await runReconciliation(user.id)
  return {
    ok: true,
    algorithmVersion: result.algorithmVersion,
    summary: result.summary,
    reason: result.reason ?? null,
  }
})
