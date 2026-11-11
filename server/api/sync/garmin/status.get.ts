import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'
import { getGarminAiConsent } from '../../../services/consent/garminAi'

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const db = useDb()
  const config = await db.query.garminConfig.findFirst({ where: eq(schema.garminConfig.userId, user.id) })
  const [counts] = await db
    .select({
      activities: sql<number>`count(*)::int`,
      withFit: sql<number>`count(*) filter (where ${schema.garminActivities.fitStatus} = 'ok')::int`,
      oldest: sql<string | null>`min(${schema.garminActivities.activityDate})`,
    })
    .from(schema.garminActivities)
    .where(and(eq(schema.garminActivities.userId, user.id), isNull(schema.garminActivities.deletedAt)))
  const recentJobs = await db.query.syncJobs.findMany({
    where: and(eq(schema.syncJobs.userId, user.id), eq(schema.syncJobs.type, 'garmin')),
    orderBy: [desc(schema.syncJobs.createdAt)],
    limit: 5,
  })
  const aiConsent = await getGarminAiConsent(user.id)
  return {
    aiConsent: { granted: aiConsent.granted, grantedAt: aiConsent.grantedAt },
    connected: config?.connected ?? false,
    mode: config?.mode ?? null,
    keyExpiresAt: config?.keyExpiresAt ?? null,
    lastSync: config?.lastSync ?? null,
    syncStatus: config?.syncStatus ?? 'disconnected',
    syncError: config?.syncError ?? null,
    backfilledFrom: config?.backfilledFrom ?? null,
    timezone: config?.timezone ?? null,
    activities: counts?.activities ?? 0,
    activitiesWithFile: counts?.withFit ?? 0,
    oldestActivity: counts?.oldest ?? null,
    recentJobs: recentJobs.map((j) => ({ id: j.id, status: j.status, startedAt: j.startedAt, finishedAt: j.finishedAt, error: j.error, stats: j.stats })),
  }
})
