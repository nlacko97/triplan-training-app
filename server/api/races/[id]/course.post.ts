import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'
import { legDistances, profileFromGpx } from '../../../services/predictor/course'
import type { CourseProfile, RaceDistanceKey } from '../../../services/predictor/types'

/**
 * Upload a GPX for one leg. Parsed server-side into a simplified elevation
 * profile (distance, elevation, totals) and stored in race_courses; the raw
 * file is not kept.
 */
const bodySchema = z.object({
  leg: z.enum(['bike', 'run']),
  gpx: z.string().min(50).max(15_000_000),
  fileName: z.string().max(200).optional().nullable(),
})

export default defineEventHandler(async (event): Promise<{ profile: CourseProfile }> => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid race id' })
  }
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid course payload', data: parsed.error.flatten() })
  }
  const db = useDb()
  const race = await db.query.races.findFirst({
    where: and(eq(schema.races.id, id), eq(schema.races.userId, user.id)),
  })
  if (!race) throw createError({ statusCode: 404, statusMessage: 'Race not found' })

  const legs = legDistances(race.distance as RaceDistanceKey, race.customDistances)
  const expected = parsed.data.leg === 'bike' ? legs.bikeM : legs.runM
  let profile: CourseProfile
  try {
    profile = profileFromGpx(parsed.data.gpx, expected || null)
  } catch (e) {
    throw createError({ statusCode: 422, statusMessage: e instanceof Error ? e.message : 'Could not parse GPX' })
  }

  try {
    await db
      .insert(schema.raceCourses)
      .values({
        userId: user.id,
        raceId: id,
        leg: parsed.data.leg,
        profile,
        distanceM: profile.distanceM,
        gainM: profile.gainM,
        lossM: profile.lossM,
        fileName: parsed.data.fileName ?? null,
      })
      .onConflictDoUpdate({
        target: [schema.raceCourses.raceId, schema.raceCourses.leg],
        set: {
          profile,
          distanceM: profile.distanceM,
          gainM: profile.gainM,
          lossM: profile.lossM,
          fileName: parsed.data.fileName ?? null,
          updatedAt: new Date(),
        },
      })
  } catch (err) {
    if ((err as { cause?: { code?: string } }).cause?.code === '42P01' || (err as { code?: string }).code === '42P01') {
      throw createError({ statusCode: 503, statusMessage: 'race_courses table is not migrated yet (run the DB migration).' })
    }
    throw err
  }
  return { profile }
})
