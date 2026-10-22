import { eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'

/** Forget the key. Synced data stays (the user can delete their account to remove it). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  await useDb()
    .update(schema.garminConfig)
    .set({ connected: false, syncStatus: 'disconnected', apiKeyEncrypted: null, updatedAt: new Date() })
    .where(eq(schema.garminConfig.userId, user.id))
  return { ok: true }
})
