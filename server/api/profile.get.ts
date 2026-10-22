import { eq } from 'drizzle-orm'
import { requireAuth } from '../utils/require-auth'
import { useDb, schema } from '../db/client'
import type { AthleteProfileInput } from '~~/shared/schemas/profile'

export default defineEventHandler(async (event): Promise<{ profile: AthleteProfileInput }> => {
  const user = requireAuth(event)
  const db = useDb()
  const row = await db.query.athleteProfiles.findFirst({
    where: eq(schema.athleteProfiles.userId, user.id),
  })
  return { profile: (row?.payload ?? {}) as AthleteProfileInput }
})
