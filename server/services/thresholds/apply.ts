import { eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { athleteMetricsSchema } from '~~/shared/schemas/metrics'
import { deriveZones } from '~~/shared/schemas/zones'
import type { ThresholdMetric } from './math'
import type { StoredMetrics } from './types'

/** HR zone ceilings as a share of LTHR (same shape as deriveHrZones), used when no explicit zones exist. */
const HR_ZONE_SHARE = [0.8, 0.89, 0.93, 1.0]

/**
 * Fields of athlete_metrics.payload a metric change touches. Pure so it can be
 * tested. LTHR has no field of its own: it is the top of HR zone 4, so all four
 * explicit boundaries are rescaled (preserving the athlete's zone shape when
 * they set custom ones).
 */
export function metricsPatch(
  metric: ThresholdMetric,
  value: number,
  stored: StoredMetrics,
  today: string,
): Record<string, unknown> {
  const v = Math.round(value)
  switch (metric) {
    case 'ftp':
      return { ftpWatts: v, ftpTestDate: today, ftpTestType: 'estimate' }
    case 'css':
      return { cssSecondsPer100m: v, cssTestDate: today }
    case 'run_threshold_pace':
      return { thresholdPacePerKmSeconds: v }
    case 'lthr': {
      const { hrZone1Bpm: a, hrZone2Bpm: b, hrZone3Bpm: c, hrZone4Bpm: d } = stored
      const hasZones = !!(a && b && c && d)
      const shares = hasZones ? [a! / d!, b! / d!, c! / d!, 1] : HR_ZONE_SHARE
      const [z1, z2, z3, z4] = shares.map((s) => Math.round(v * s))
      return { hrZone1Bpm: z1, hrZone2Bpm: z2, hrZone3Bpm: z3, hrZone4Bpm: z4 }
    }
  }
}

const TEST_META: Record<ThresholdMetric, { type: string; unit: string }> = {
  ftp: { type: 'ftp', unit: 'W' },
  css: { type: 'css', unit: 's/100m' },
  run_threshold_pace: { type: 'run_threshold_pace', unit: 's/km' },
  lthr: { type: 'lthr', unit: 'bpm' },
}

/**
 * Apply an accepted suggestion to athlete_metrics, validating through the same
 * zod schema as PUT /api/metrics and recomputing the derived zones. Other
 * payload keys (including legacy values the schema's enums reject, such as a
 * free-text ftpTestType) are preserved untouched.
 */
export async function applySuggestion(userId: string, metric: ThresholdMetric, value: number, note: string) {
  const db = useDb()
  const row = await db.query.athleteMetrics.findFirst({ where: eq(schema.athleteMetrics.userId, userId) })
  const existing = (row?.payload ?? {}) as StoredMetrics
  const today = await loadAthleteToday(userId, db)
  const patch = metricsPatch(metric, value, existing, today)

  const merged = { ...existing, ...patch }
  const forValidation = { ...merged }
  const tt = forValidation.ftpTestType
  if (tt !== undefined && tt !== null && !['ramp', '20min', 'mmp', 'estimate'].includes(String(tt))) forValidation.ftpTestType = null
  const parsed = athleteMetricsSchema.safeParse(forValidation)
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Suggested value is outside the allowed range', data: parsed.error.flatten() })
  }
  const zones = deriveZones(parsed.data)
  const payload = { ...merged, powerZones: zones.power, paceZones: zones.pace, hrZones: zones.hr }
  const now = new Date()
  await db.transaction(async (tx) => {
    if (row) {
      await tx.update(schema.athleteMetrics).set({ payload, updatedAt: now }).where(eq(schema.athleteMetrics.userId, userId))
    } else {
      await tx.insert(schema.athleteMetrics).values({ userId, payload, updatedAt: now })
    }
    await tx.insert(schema.testingHistory).values({
      userId,
      testType: TEST_META[metric].type,
      value: Math.round(value),
      unit: TEST_META[metric].unit,
      notes: note,
      testedAt: now,
    })
  })
  return { metrics: parsed.data, zones }
}
