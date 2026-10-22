import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'

/** Remove a leg's uploaded course (back to the flat fallback). `?leg=bike|run` */
export default defineEventHandler(async (event): Promise<{ ok: true }> => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  const leg = getQuery(event).leg
  if (!Number.isInteger(id) || id <= 0 || (leg !== 'bike' && leg !== 'run')) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid race id or leg' })
  }
  await useDb()
    .delete(schema.raceCourses)
    .where(and(eq(schema.raceCourses.raceId, id), eq(schema.raceCourses.userId, user.id), eq(schema.raceCourses.leg, leg)))
  return { ok: true }
})
