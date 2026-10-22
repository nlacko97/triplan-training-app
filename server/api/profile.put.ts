import { eq } from 'drizzle-orm'
import { requireAuth } from '../utils/require-auth'
import { useDb, schema } from '../db/client'
import { athleteProfileSchema, type AthleteProfileInput } from '~~/shared/schemas/profile'

/**
 * Replace the user's profile payload. Partial inputs are allowed — the body is
 * what gets stored, so the client should send the full shape it wants (or merge
 * client-side and then PUT).
 */
export default defineEventHandler(async (event): Promise<{ profile: AthleteProfileInput }> => {
  const user = requireAuth(event)
  const body = await readBody(event)
  const parsed = athleteProfileSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid profile payload',
      data: parsed.error.flatten(),
    })
  }

  const db = useDb()
  const now = new Date()
  const existing = await db.query.athleteProfiles.findFirst({
    where: eq(schema.athleteProfiles.userId, user.id),
  })

  if (existing) {
    await db
      .update(schema.athleteProfiles)
      .set({ payload: parsed.data, updatedAt: now })
      .where(eq(schema.athleteProfiles.userId, user.id))
  } else {
    await db.insert(schema.athleteProfiles).values({
      userId: user.id,
      payload: parsed.data,
      updatedAt: now,
    })
  }

  return { profile: parsed.data }
})
