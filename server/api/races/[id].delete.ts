import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'

export default defineEventHandler(async (event): Promise<{ ok: true }> => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid race id' })
  }

  const db = useDb()
  const deleted = await db
    .delete(schema.races)
    .where(and(eq(schema.races.id, id), eq(schema.races.userId, user.id)))
    .returning({ id: schema.races.id })

  if (deleted.length === 0) {
    throw createError({ statusCode: 404, statusMessage: 'Race not found' })
  }
  return { ok: true }
})
