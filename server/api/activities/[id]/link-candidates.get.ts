import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'
import { liveWorkouts } from '../../../utils/workouts'
import { listCandidates } from '../../../services/workouts/activityLink'
import type { ApiLinkCandidates } from '~~/shared/schemas/workouts'

/** Workouts the athlete can attach to this activity: its day's calendar and plan, plus the library. */
export default defineEventHandler(async (event): Promise<ApiLinkCandidates> => {
  const user = requireAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing activity id' })
  const row = await useDb().query.intervalsIcuWorkouts.findFirst({
    columns: { workoutDate: true },
    where: and(
      eq(schema.intervalsIcuWorkouts.userId, user.id),
      eq(schema.intervalsIcuWorkouts.externalId, id),
      liveWorkouts(),
    ),
  })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Activity not found' })
  return { candidates: await listCandidates(user.id, row.workoutDate) }
})
