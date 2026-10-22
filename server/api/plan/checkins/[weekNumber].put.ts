import { requireAuth } from '../../../utils/require-auth'
import { resolveActivePlanId } from '../../../utils/plan'
import { useDb, schema } from '../../../db/client'
import {
  weeklyCheckinInputSchema,
  type ApiWeeklyCheckin,
} from '~~/shared/schemas/sessionLog'

/**
 * Upsert the weekly check-in for the user's active plan. Unique on
 * (userId, weekNumber) — a single check-in per week, replaced in place.
 */
export default defineEventHandler(async (event): Promise<{ checkin: ApiWeeklyCheckin }> => {
  const user = requireAuth(event)
  const weekNumber = Number(getRouterParam(event, 'weekNumber'))
  if (!Number.isInteger(weekNumber) || weekNumber <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid week number' })
  }

  const body = await readBody(event)
  const parsed = weeklyCheckinInputSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid check-in payload',
      data: parsed.error.flatten(),
    })
  }

  const planId = await resolveActivePlanId(user.id)
  if (!planId) throw createError({ statusCode: 404, statusMessage: 'No active plan' })

  const db = useDb()
  const values = {
    userId: user.id,
    planId,
    weekNumber,
    sleep: parsed.data.sleep ?? null,
    soreness: parsed.data.soreness ?? null,
    motivation: parsed.data.motivation ?? null,
    comments: parsed.data.comments ?? null,
    checkinAt: new Date(),
  }

  const [row] = await db
    .insert(schema.weeklyCheckins)
    .values(values)
    .onConflictDoUpdate({
      target: [schema.weeklyCheckins.userId, schema.weeklyCheckins.weekNumber],
      set: {
        planId: values.planId,
        sleep: values.sleep,
        soreness: values.soreness,
        motivation: values.motivation,
        comments: values.comments,
        checkinAt: values.checkinAt,
      },
    })
    .returning()

  if (!row) throw createError({ statusCode: 500, statusMessage: 'Failed to upsert check-in' })

  return {
    checkin: {
      weekNumber: row.weekNumber,
      sleep: row.sleep,
      soreness: row.soreness,
      motivation: row.motivation,
      comments: row.comments,
      checkinAt: row.checkinAt.toISOString(),
    },
  }
})
