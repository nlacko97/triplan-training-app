import { z } from 'zod/v4'
import { SPORT_TYPES } from '../sync/normalize'
import { addDays } from './format'

/** Shared input pieces so every tool describes dates and sports the same way. */

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD')
export const sport = z.enum(SPORT_TYPES)
export const activityId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,40}$/)
  .describe('intervals.icu activity id as returned by get_activities, e.g. "i199312316"')

export const windowInput = {
  from: isoDate.optional().describe('First day (inclusive). Defaults to `to` minus `days` + 1.'),
  to: isoDate.optional().describe("Last day (inclusive). Defaults to the athlete's today."),
  days: z.number().int().min(1).max(366).optional().describe('Window length when `from` is omitted.'),
}

/** Resolve from/to/days into a concrete, capped window. */
export function resolveWindow(
  input: { from?: string; to?: string; days?: number },
  today: string,
  defaultDays: number,
  maxDays: number,
): { from: string; to: string; days: number } {
  const to = input.to ?? today
  let from = input.from ?? addDays(to, -((input.days ?? defaultDays) - 1))
  const minFrom = addDays(to, -(maxDays - 1))
  if (from < minFrom) from = minFrom
  if (from > to) from = to
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  return { from, to, days }
}
