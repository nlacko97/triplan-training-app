import { eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const db = useDb()
  await db
    .update(schema.intervalsIcuConfig)
    .set({
      connected: false,
      syncStatus: 'disconnected',
      apiKeyEncrypted: null,
      updatedAt: new Date(),
    })
    .where(eq(schema.intervalsIcuConfig.userId, user.id))
  return { ok: true }
})
