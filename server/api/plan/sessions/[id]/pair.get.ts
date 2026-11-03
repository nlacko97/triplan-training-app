import { requireAuth } from '../../../../utils/require-auth'
import { resolveActiveSession } from '../../../../utils/plan'
import { listPairCandidates, type PairCandidate } from '../../../../services/reconcile/pair'

/** Synced workouts within a day of this session that it could be paired with. */
export default defineEventHandler(async (event): Promise<{ candidates: PairCandidate[] }> => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) throw createError({ statusCode: 400, statusMessage: 'Invalid session id' })
  const resolved = await resolveActiveSession(user.id, id)
  if (!resolved) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  // The effective date (a move) arrives from the client; fall back to the stored one.
  const q = getQuery(event).date
  const date = typeof q === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : resolved.session.scheduledDate
  return { candidates: await listPairCandidates(user.id, resolved.planId, date) }
})
