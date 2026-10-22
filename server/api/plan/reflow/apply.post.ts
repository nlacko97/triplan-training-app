import { requireAuth } from '../../../utils/require-auth'
import { applyReflow, getReflow, recordDecision } from '../../../services/review/reflowService'

/**
 * Apply or dismiss the current reflow proposal. Body:
 * `{ signature: string, decision?: 'apply' | 'dismiss' }`. The proposal is
 * recomputed server-side and must still match `signature`, so a stale preview
 * can't apply a different plan. Applied changes are coach_actions rows in a new
 * coach thread and can be reverted from /coach.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const body = ((await readBody(event).catch(() => null)) ?? {}) as {
    signature?: unknown
    decision?: unknown
  }
  if (typeof body.signature !== 'string' || !body.signature) {
    throw createError({ statusCode: 400, statusMessage: 'signature is required' })
  }
  const decision = body.decision === 'dismiss' ? 'dismiss' : 'apply'

  const { proposal } = await getReflow(user.id)
  if (!proposal || proposal.signature !== body.signature) {
    throw createError({
      statusCode: 409,
      statusMessage: 'The week changed since this proposal was made. Refresh and review it again.',
    })
  }

  if (decision === 'dismiss') {
    await recordDecision(user.id, proposal, 'dismissed', null, [])
    return { decision: 'dismissed' as const }
  }

  const { threadId, actionIds } = await applyReflow(user.id, proposal)
  await recordDecision(user.id, proposal, 'applied', threadId, actionIds)
  return { decision: 'applied' as const, threadId, actionIds }
})
