import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'
import { encryptSecret } from '../../../utils/crypto'
import { testConnection, IntervalsIcuApiError } from '../../../services/sync/intervalsIcu'

const bodySchema = z.object({
  athleteId: z.string().trim().min(1, 'Athlete ID is required'),
  apiKey: z.string().trim().min(8, 'API key looks too short'),
})

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const body = await readBody(event)
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid credentials payload',
      data: parsed.error.flatten(),
    })
  }

  const creds = parsed.data
  try {
    const result = await testConnection(creds)
    if (!result.ok) {
      throw createError({
        statusCode: 400,
        statusMessage: 'intervals.icu rejected those credentials.',
      })
    }

    const db = useDb()
    const now = new Date()
    const timezone = typeof result.athlete?.timezone === 'string' ? result.athlete.timezone : null
    await db
      .insert(schema.intervalsIcuConfig)
      .values({
        userId: user.id,
        athleteId: creds.athleteId,
        apiKeyEncrypted: encryptSecret(creds.apiKey),
        connected: true,
        syncStatus: 'connected',
        syncError: null,
        athleteInfo: (result.athlete ?? null) as Record<string, unknown> | null,
        timezone,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.intervalsIcuConfig.userId,
        set: {
          athleteId: creds.athleteId,
          apiKeyEncrypted: encryptSecret(creds.apiKey),
          connected: true,
          syncStatus: 'connected',
          syncError: null,
          athleteInfo: (result.athlete ?? null) as Record<string, unknown> | null,
          timezone,
          updatedAt: now,
        },
      })

    return { ok: true, athlete: result.athlete }
  } catch (err) {
    if (err instanceof IntervalsIcuApiError) {
      throw createError({
        statusCode: err.status === 401 ? 401 : 400,
        statusMessage: err.message,
      })
    }
    throw err
  }
})
