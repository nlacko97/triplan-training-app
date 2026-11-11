import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { groupWellness, importActivities, importHrZones, importThresholdHistory, importWellness } from '../../../services/garmin/exportImport'

const record = z.record(z.string(), z.unknown())

const bodySchema = z.object({
  /** Raw `summarizedActivitiesExport` entries. */
  activities: z.array(record).max(500).default([]),
  /** Raw UDSFile and sleepData records. */
  uds: z.array(record).max(500).default([]),
  sleep: z.array(record).max(500).default([]),
  /** Raw healthStatusData records (overnight HRV). */
  health: z.array(record).max(500).default([]),
  hrZones: z.array(record).max(20).default([]),
  /** Garmin's dated threshold changes, already reduced by `exportBiometricsToThresholds`. */
  thresholds: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        values: z
          .object({
            ftpWatts: z.number().int().min(60).max(600).optional(),
            runThresholdSecPerKm: z.number().int().min(150).max(600).optional(),
            lthr: z.object({ default: z.number().int().min(100).max(220) }).optional(),
          })
          .strict(),
      }),
    )
    .max(2000)
    .optional(),
})

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid import batch.' })
  const { activities, uds, sleep, health, hrZones, thresholds } = parsed.data
  const a = await importActivities(user.id, activities)
  const days = await importWellness(user.id, groupWellness(uds, sleep, health))
  if (hrZones.length) await importHrZones(user.id, hrZones)
  if (thresholds) await importThresholdHistory(user.id, thresholds)
  return { ok: true, activities: a.inserted, skippedActivities: a.skipped, days }
})
