import { eq } from 'drizzle-orm'
import { requireAuth } from '../utils/require-auth'
import { useDb, schema } from '../db/client'
import { deriveZones, type DerivedZones } from '~~/shared/schemas/zones'
import type { AthleteMetricsInput } from '~~/shared/schemas/metrics'

export default defineEventHandler(
  async (event): Promise<{ metrics: AthleteMetricsInput; zones: DerivedZones }> => {
    const user = requireAuth(event)
    const db = useDb()
    const row = await db.query.athleteMetrics.findFirst({
      where: eq(schema.athleteMetrics.userId, user.id),
    })
    const metrics = (row?.payload ?? {}) as AthleteMetricsInput
    return { metrics, zones: deriveZones(metrics) }
  },
)
