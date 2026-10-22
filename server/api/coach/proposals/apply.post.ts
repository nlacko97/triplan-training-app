import { requireAuth } from '../../../utils/require-auth'
import { userToday } from '../../../services/technique/load'
import { proposalSchema } from '../../../services/coachTools/tools/proposals'
import { applyProposal } from '../../../services/coachTools/apply'

/**
 * POST /api/coach/proposals/apply { proposal }: the athlete accepted a coach
 * tool proposal (propose_note / propose_threshold_update / propose_week).
 * The proposal is re-validated here; the session user is the only owner it
 * can be applied to.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const body = (await readBody(event)) as { proposal?: unknown } | null
  const parsed = proposalSchema.safeParse(body?.proposal)
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid proposal', data: parsed.error.issues })
  }
  return { ok: true, ...(await applyProposal(user.id, parsed.data, await userToday(user.id))) }
})
