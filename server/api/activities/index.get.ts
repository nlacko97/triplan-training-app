import { z } from 'zod'
import { and, eq, gte, lte, desc, inArray, isNull } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { SPORT_TYPES, type Activity } from '../../services/sync/normalize'

const querySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sport: z.enum(SPORT_TYPES).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
})

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const q = getQuery(event)
  const parsed = querySchema.safeParse(q)
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid query', data: parsed.error.flatten() })
  }
  const { from, to, sport, limit } = parsed.data
  const db = useDb()

  const conditions = [userLiveWorkouts(user.id)]
  if (from) conditions.push(gte(schema.intervalsIcuWorkouts.workoutDate, from))
  if (to) conditions.push(lte(schema.intervalsIcuWorkouts.workoutDate, to))
  if (sport) conditions.push(eq(schema.intervalsIcuWorkouts.sportType, sport))

  const rows = await db.query.intervalsIcuWorkouts.findMany({
    where: and(...conditions),
    orderBy: [desc(schema.intervalsIcuWorkouts.workoutDate)],
    limit: limit ?? 200,
  })

  const ids = rows.map((r) => r.externalId)
  const links = ids.length
    ? await db
        .select({ activityExternalId: schema.activityWorkoutLinks.activityExternalId, title: schema.activityWorkoutLinks.title })
        .from(schema.activityWorkoutLinks)
        .where(
          and(
            eq(schema.activityWorkoutLinks.userId, user.id),
            inArray(schema.activityWorkoutLinks.activityExternalId, ids),
            isNull(schema.activityWorkoutLinks.deletedAt),
          ),
        )
    : []
  const linkedTitle = new Map(links.map((l) => [l.activityExternalId, l.title]))

  return {
    activities: rows.map((r) => ({
      id: r.id,
      ...(r.payload as unknown as Activity),
      linkedWorkoutTitle: linkedTitle.get(r.externalId) ?? null,
    })),
  }
})
