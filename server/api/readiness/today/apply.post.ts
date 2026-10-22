import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { AdjustConflict, applyReadinessProposal } from '../../../services/adjust/service'
import type { ReadinessTodayResponse } from '../../../services/adjust/types'

const Body = z.object({ proposalId: z.string().min(1).max(64) })

/** Apply the proposal the athlete is looking at (echoed by id). Idempotent. */
export default defineEventHandler(async (event): Promise<ReadinessTodayResponse> => {
  const user = requireAuth(event)
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'proposalId required' })
  try {
    return await applyReadinessProposal(user.id, parsed.data.proposalId)
  } catch (err) {
    if (err instanceof AdjustConflict) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
