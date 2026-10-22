import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam, resolveActivePlanId } from '../../../utils/plan'
import { useDb, schema } from '../../../db/client'
import { eq } from 'drizzle-orm'
import { findLibraryWorkout, listLibraryPushes } from '../../../services/workouts/library'
import type { ApiLibraryPushes } from '~~/shared/schemas/workouts'

/**
 * Where this library workout is on the intervals.icu calendar (direct
 * pushes), plus the active plan's date range so the UI knows which dates
 * "Add to plan" accepts.
 */
export default defineEventHandler(
  async (event): Promise<ApiLibraryPushes> => {
    const user = requireAuth(event)
    const id = parseIdParam(getRouterParam(event, 'id'))
    if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid workout id' })
    const row = await findLibraryWorkout(user.id, id)
    if (!row) throw createError({ statusCode: 404, statusMessage: 'Workout not found' })
    const planId = await resolveActivePlanId(user.id)
    const plan = planId
      ? await useDb().query.trainingPlans.findFirst({
          where: eq(schema.trainingPlans.id, planId),
          columns: { startDate: true, endDate: true },
        })
      : null
    return { pushes: await listLibraryPushes(user.id, row), plan: plan ?? null }
  },
)
