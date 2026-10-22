import { eq, asc } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import type { Race } from '../../db/schema/plan'

export default defineEventHandler(async (event): Promise<{ races: Race[] }> => {
  const user = requireAuth(event)
  const db = useDb()
  const rows = await db.query.races.findMany({
    where: eq(schema.races.userId, user.id),
    orderBy: [asc(schema.races.raceDate)],
  })
  return { races: rows }
})
