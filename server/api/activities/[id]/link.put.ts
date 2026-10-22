import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'
import { liveWorkouts } from '../../../utils/workouts'
import { draftFromInput, saveLink, loadLinkedPlanned } from '../../../services/workouts/activityLink'
import { activityLinkInputSchema, type ApiLinkedPlanned } from '~~/shared/schemas/workouts'

/** Manually link this activity to a planned workout (replaces any current link). */
export default defineEventHandler(async (event): Promise<ApiLinkedPlanned | null> => {
  const user = requireAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing activity id' })
  const parsed = activityLinkInputSchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid link' })
  const row = await useDb().query.intervalsIcuWorkouts.findFirst({
    columns: { workoutDate: true },
    where: and(
      eq(schema.intervalsIcuWorkouts.userId, user.id),
      eq(schema.intervalsIcuWorkouts.externalId, id),
      liveWorkouts(),
    ),
  })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Activity not found' })
  const draft = await draftFromInput(user.id, parsed.data, row.workoutDate)
  if (!draft) throw createError({ statusCode: 404, statusMessage: 'That workout no longer exists' })
  await saveLink(user.id, id, draft, 'manual')
  return loadLinkedPlanned(user.id, id)
})
