import { eq } from 'drizzle-orm'
import { useDb, schema, type Db } from '../db/client'
import { isValidTimeZone, localTodayIso } from './date-tz'

/**
 * The athlete's IANA timezone: intervals.icu profile → Garmin profile (stored
 * at connect) → the user's own setting → 'UTC'. Garmin-only athletes have no
 * intervals config, so every "today" must come through here, not straight
 * from `intervals_icu_config.timezone`.
 */
export async function loadAthleteTimezone(userId: string, db: Db = useDb()): Promise<string> {
  const [icu, garmin, u] = await Promise.all([
    db.query.intervalsIcuConfig.findFirst({
      where: eq(schema.intervalsIcuConfig.userId, userId),
      columns: { timezone: true },
    }),
    db.query.garminConfig.findFirst({
      where: eq(schema.garminConfig.userId, userId),
      columns: { timezone: true },
    }),
    db.query.user.findFirst({ where: eq(schema.user.id, userId), columns: { timezone: true } }),
  ])
  return pickTimezone(icu?.timezone, garmin?.timezone, u?.timezone)
}

/** Today's YYYY-MM-DD in the athlete's timezone. */
export async function loadAthleteToday(userId: string, db: Db = useDb()): Promise<string> {
  return localTodayIso(await loadAthleteTimezone(userId, db))
}

/** First valid zone wins; 'UTC' when none is. */
export function pickTimezone(...candidates: Array<string | null | undefined>): string {
  for (const tz of candidates) {
    if (tz && isValidTimeZone(tz)) return tz
  }
  return 'UTC'
}
