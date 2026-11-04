import { useDb, schema } from '../../db/client'
import { nextCustomSessionKey } from '../../utils/plan'
import { addDays, differenceInCalendarDays, isoDate, parseISO } from './date'

/**
 * Insert one `source = 'custom'` row into a plan. Shared by the "add custom
 * session" route and shared sessions ("train with…"), so both address weeks
 * and days the same way. The plan itself stays intact.
 */

export type CustomSessionInsert = {
  planId: number
  weekNumber: number
  dayOfWeek: number
  /** Defaults to the date implied by the plan start + week + day. */
  scheduledDate?: string
  type: string
  title: string
  description?: string | null
  durationMin?: number | null
  target?: Record<string, unknown>
}

export async function insertCustomSession(planStartDate: string, input: CustomSessionInsert) {
  const sessionKey = await nextCustomSessionKey(input.planId, input.weekNumber, input.dayOfWeek)
  const scheduled =
    input.scheduledDate ??
    isoDate(addDays(parseISO(planStartDate), (input.weekNumber - 1) * 7 + (input.dayOfWeek - 1)))
  const [row] = await useDb()
    .insert(schema.planSessions)
    .values({
      planId: input.planId,
      weekNumber: input.weekNumber,
      dayOfWeek: input.dayOfWeek,
      sessionKey,
      type: input.type,
      title: input.title,
      description: input.description ?? null,
      durationMin: input.durationMin ?? null,
      target: input.target ?? {},
      scheduledDate: scheduled,
      source: 'custom',
    })
    .returning()
  if (!row) throw createError({ statusCode: 500, statusMessage: 'Failed to add custom session' })
  return row
}

/** Week (1-based) and ISO day (Mon=1) of `date` relative to the plan start. */
export function weekAndDay(planStartDate: string, date: string): { weekNumber: number; dayOfWeek: number } {
  const offset = differenceInCalendarDays(parseISO(date), parseISO(planStartDate))
  return { weekNumber: Math.floor(offset / 7) + 1, dayOfWeek: (offset % 7) + 1 }
}
