import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { raceInputSchema } from '~~/shared/schemas/race'
import type { Race } from '../../db/schema/plan'

export default defineEventHandler(async (event): Promise<{ race: Race }> => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid race id' })
  }

  const body = await readBody(event)
  const parsed = raceInputSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid race payload',
      data: parsed.error.flatten(),
    })
  }

  const db = useDb()
  const [row] = await db
    .update(schema.races)
    .set({
      name: parsed.data.name,
      distance: parsed.data.distance,
      customDistances: parsed.data.customDistances ?? null,
      raceDate: parsed.data.raceDate,
      location: parsed.data.location ?? null,
      notes: parsed.data.notes ?? null,
    })
    .where(and(eq(schema.races.id, id), eq(schema.races.userId, user.id)))
    .returning()

  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Race not found' })
  }
  return { race: row }
})
