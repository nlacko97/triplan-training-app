import { and, asc, eq, gte } from 'drizzle-orm'
import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { addDaysIso, localTodayIso } from '../../utils/date-tz'
import type { GarminDay } from '~~/shared/types/garmin'

const querySchema = z.object({ days: z.coerce.number().int().min(1).max(400).default(14) })

/** Normalized Garmin daily wellness (sleep stages, HRV status, Body Battery, stress), oldest first. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const { days } = querySchema.parse(getQuery(event))
  const db = useDb()
  const config = await db.query.garminConfig.findFirst({ where: eq(schema.garminConfig.userId, user.id) })
  if (!config) return { connected: false, days: [] as GarminDay[] }
  const from = addDaysIso(localTodayIso(config.timezone), -(days - 1))
  const rows = await db
    .select({ payload: schema.garminDaily.payload })
    .from(schema.garminDaily)
    .where(and(eq(schema.garminDaily.userId, user.id), gte(schema.garminDaily.entryDate, from)))
    .orderBy(asc(schema.garminDaily.entryDate))
  return { connected: config.connected, days: rows.map((r) => r.payload as unknown as GarminDay) }
})
