import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { groupWellness, importActivities, importHrZones, importWellness } from '../../../services/garmin/exportImport'

const record = z.record(z.string(), z.unknown())

const bodySchema = z.object({
  /** Raw `summarizedActivitiesExport` entries. */
  activities: z.array(record).max(500).default([]),
  /** Raw UDSFile and sleepData records. */
  uds: z.array(record).max(500).default([]),
  sleep: z.array(record).max(500).default([]),
  hrZones: z.array(record).max(20).default([]),
})

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid import batch.' })
  const { activities, uds, sleep, hrZones } = parsed.data
  const a = await importActivities(user.id, activities)
  const days = await importWellness(user.id, groupWellness(uds, sleep))
  if (hrZones.length) await importHrZones(user.id, hrZones)
  return { ok: true, activities: a.inserted, skippedActivities: a.skipped, days }
})
