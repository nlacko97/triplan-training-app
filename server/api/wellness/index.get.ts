import { z } from 'zod'
import { and, eq, gte, lte, asc } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import type { Wellness } from '../../services/sync/normalize'

const querySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const q = getQuery(event)
  const parsed = querySchema.safeParse(q)
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid query' })
  }
  const { from, to } = parsed.data
  const db = useDb()

  const conditions = [eq(schema.intervalsIcuWellness.userId, user.id)]
  if (from) conditions.push(gte(schema.intervalsIcuWellness.entryDate, from))
  if (to) conditions.push(lte(schema.intervalsIcuWellness.entryDate, to))

  const rows = await db.query.intervalsIcuWellness.findMany({
    where: and(...conditions),
    orderBy: [asc(schema.intervalsIcuWellness.entryDate)],
  })

  return {
    entries: rows.map((r) => r.payload as unknown as Wellness),
  }
})
