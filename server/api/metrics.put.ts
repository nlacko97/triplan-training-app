import { eq } from 'drizzle-orm'
import { requireAuth } from '../utils/require-auth'
import { useDb, schema } from '../db/client'
import { athleteMetricsSchema, type AthleteMetricsInput } from '~~/shared/schemas/metrics'
import { deriveZones, type DerivedZones } from '~~/shared/schemas/zones'
import { recordThresholdChange } from '../services/load/thresholds'
import { localTodayIso } from '../utils/date-tz'

/**
 * Save metrics + recompute zones in the same write. Storing the derived bands
 * alongside the inputs means downstream readers (workout pages, AI prompts)
 * don't need to redo the math on every read.
 */
export default defineEventHandler(
  async (event): Promise<{ metrics: AthleteMetricsInput; zones: DerivedZones }> => {
    const user = requireAuth(event)
    const body = await readBody(event)
    const parsed = athleteMetricsSchema.safeParse(body)
    if (!parsed.success) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid metrics payload',
        data: parsed.error.flatten(),
      })
    }

    const zones = deriveZones(parsed.data)
    const stored = {
      ...parsed.data,
      powerZones: zones.power,
      paceZones: zones.pace,
      hrZones: zones.hr,
    }

    const db = useDb()
    const now = new Date()
    const existing = await db.query.athleteMetrics.findFirst({
      where: eq(schema.athleteMetrics.userId, user.id),
    })
    if (existing) {
      await db
        .update(schema.athleteMetrics)
        .set({ payload: stored, updatedAt: now })
        .where(eq(schema.athleteMetrics.userId, user.id))
    } else {
      await db
        .insert(schema.athleteMetrics)
        .values({ userId: user.id, payload: stored, updatedAt: now })
    }

    // Threshold history drives in-house training load (Garmin-sourced activities).
    const [garmin, intervals] = await Promise.all([
      db.query.garminConfig.findFirst({ where: eq(schema.garminConfig.userId, user.id) }),
      db.query.intervalsIcuConfig.findFirst({ where: eq(schema.intervalsIcuConfig.userId, user.id) }),
    ])
    await recordThresholdChange(user.id, localTodayIso(garmin?.timezone ?? intervals?.timezone), {
      ftpWatts: parsed.data.ftpWatts ?? null,
      runThresholdSecPerKm: parsed.data.thresholdPacePerKmSeconds ?? null,
      swimCssSecPer100m: parsed.data.cssSecondsPer100m ?? null,
      maxHr: parsed.data.maxHr ?? null,
    })

    return { metrics: parsed.data, zones }
  },
)
