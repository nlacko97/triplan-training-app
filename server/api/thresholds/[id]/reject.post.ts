import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'

/**
 * Reject a pending suggestion. The row is kept: detection stays silent for that
 * metric until a materially different estimate (see PROPOSE_MIN_DELTA) appears.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id)) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  const T = schema.thresholdSuggestions
  const res = await useDb()
    .update(T)
    .set({ status: 'rejected', resolvedAt: new Date() })
    .where(and(eq(T.id, id), eq(T.userId, user.id), eq(T.status, 'pending')))
    .returning({ id: T.id })
  if (!res.length) throw createError({ statusCode: 404, statusMessage: 'Pending suggestion not found' })
  return { ok: true }
})
