import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { raceInputSchema } from '~~/shared/schemas/race'
import type { Race } from '../../db/schema/plan'

export default defineEventHandler(async (event): Promise<{ race: Race }> => {
  const user = requireAuth(event)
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
  const rows = await db
    .insert(schema.races)
    .values({
      userId: user.id,
      name: parsed.data.name,
      distance: parsed.data.distance,
      customDistances: parsed.data.customDistances ?? null,
      raceDate: parsed.data.raceDate,
      location: parsed.data.location ?? null,
      notes: parsed.data.notes ?? null,
    })
    .returning()
  const row = rows[0]
  if (!row) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to create race' })
  }
  return { race: row }
})
