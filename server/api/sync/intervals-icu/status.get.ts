import { and, eq, desc } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const db = useDb()

  const config = await db.query.intervalsIcuConfig.findFirst({
    where: eq(schema.intervalsIcuConfig.userId, user.id),
  })

  const recentJobs = await db.query.syncJobs.findMany({
    where: and(eq(schema.syncJobs.userId, user.id), eq(schema.syncJobs.type, 'intervals_icu')),
    orderBy: [desc(schema.syncJobs.createdAt)],
    limit: 10,
  })

  return {
    connected: config?.connected ?? false,
    athleteId: config?.athleteId ?? null,
    lastSync: config?.lastSync ?? null,
    syncStatus: config?.syncStatus ?? 'disconnected',
    syncError: config?.syncError ?? null,
    athleteInfo: config?.athleteInfo ?? null,
    timezone: config?.timezone ?? null,
    recentJobs: recentJobs.map((j) => ({
      id: j.id,
      type: j.type,
      status: j.status,
      startedAt: j.startedAt,
      finishedAt: j.finishedAt,
      error: j.error,
      stats: j.stats,
      createdAt: j.createdAt,
    })),
  }
})
