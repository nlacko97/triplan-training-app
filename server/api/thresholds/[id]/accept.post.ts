import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'
import { applySuggestion } from '../../../services/thresholds/apply'

/** Accept a pending suggestion: writes athlete_metrics (+ testing_history). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id)) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  const db = useDb()
  const T = schema.thresholdSuggestions
  const row = await db.query.thresholdSuggestions.findFirst({ where: and(eq(T.id, id), eq(T.userId, user.id)) })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Suggestion not found' })
  if (row.status !== 'pending') throw createError({ statusCode: 409, statusMessage: `Suggestion already ${row.status}` })

  const method = (row.evidence as { method?: string }).method ?? 'auto-detected'
  const result = await applySuggestion(user.id, row.metric, row.proposedValue, `Accepted detected threshold (${method})`)
  await db.update(T).set({ status: 'accepted', resolvedAt: new Date() }).where(eq(T.id, id))
  return { ok: true, ...result }
})
