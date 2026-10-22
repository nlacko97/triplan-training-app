import { requireAuth } from '../../../utils/require-auth'
import { getReflow, type ReflowResult } from '../../../services/review/reflowService'

/**
 * Reflow proposal for the current week, or `proposal: null` when no key
 * session was missed (or the athlete already applied/dismissed this exact
 * proposal). Proposals are validated against the coach policy.
 */
export default defineEventHandler(async (event): Promise<ReflowResult> => {
  const user = requireAuth(event)
  return getReflow(user.id)
})
