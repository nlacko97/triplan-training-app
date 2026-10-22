import { pgTable, text, timestamp, jsonb, serial, date, boolean, uniqueIndex, primaryKey, customType, index } from 'drizzle-orm/pg-core'
import { user } from './auth'

/**
 * Garmin Connect, pulled directly (no intervals.icu in between).
 *
 * v1 uses the Garmin Connect Personal API: each athlete creates a key on
 * Garmin Connect web, we exchange it for a 24 h access token on demand. A
 * Starter (business) app later delivers the same payloads by push; the tables
 * below are source-shape agnostic so both paths land in the same rows.
 *
 * Every table keeps the untouched Garmin JSON (`raw` / `summary`) so the
 * normalizer and load engine can be replayed without refetching.
 */

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
})

export const garminConfig = pgTable('garmin_config', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  /** 'personal' = Personal API key (pull). 'oauth' reserved for the Starter app (push). */
  mode: text('mode', { enum: ['personal', 'oauth'] }).notNull().default('personal'),
  apiKeyEncrypted: text('api_key_encrypted'),
  /** Personal keys expire after 30 d–1 y; null when unknown. */
  keyExpiresAt: timestamp('key_expires_at', { withTimezone: true }),
  connected: boolean('connected').notNull().default(false),
  /** Garmin user profile id (userProfilePk), stable across keys. */
  garminUserId: text('garmin_user_id'),
  timezone: text('timezone'),
  lastSync: timestamp('last_sync', { withTimezone: true }),
  /** Oldest date fully backfilled (daily + activities). Backfill walks back from today. */
  backfilledFrom: date('backfilled_from'),
  syncStatus: text('sync_status').notNull().default('disconnected'),
  syncError: text('sync_error'),
  /** Garmin's own HR zone setup (LTHR / resting / max used), refreshed each sync. */
  hrZones: jsonb('hr_zones').$type<Record<string, unknown>[] | null>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const garminActivities = pgTable(
  'garmin_activities',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Garmin activityId. Same value intervals.icu stores as `external_id`. */
    garminActivityId: text('garmin_activity_id').notNull(),
    /** Local start date (startTimeLocal). */
    activityDate: date('activity_date').notNull(),
    /** Garmin activityType.typeKey (e.g. 'running', 'lap_swimming'). */
    typeKey: text('type_key'),
    /** Untouched activity-list JSON (~140 summary fields). */
    summary: jsonb('summary').$type<Record<string, unknown>>().notNull(),
    /**
     * Load engine output (shared/load): every load variant, the chosen one, the
     * thresholds used and the engine version. Recomputed when the engine or the
     * athlete's thresholds change.
     */
    computed: jsonb('computed').$type<Record<string, unknown> | null>(),
    /** 'pending' | 'ok' | 'unavailable' (no file) | 'error' | 'parent' (multisport leg: uses the parent's file). */
    fitStatus: text('fit_status').notNull().default('pending'),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
    /** Set when Garmin stops returning the activity (deleted upstream). */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => ({
    garminActivitiesUnique: uniqueIndex('garmin_activities_unique').on(t.userId, t.garminActivityId),
    garminActivitiesDate: index('garmin_activities_user_date').on(t.userId, t.activityDate),
  }),
)

/**
 * Original activity files. Kept so streams can be re-derived (load engine,
 * records, durability) without hitting Garmin again. ~150–400 KB each.
 */
export const garminFitFiles = pgTable(
  'garmin_fit_files',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    garminActivityId: text('garmin_activity_id').notNull(),
    /** The .fit bytes (unzipped from Garmin's download). */
    fit: bytea('fit').notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.userId, t.garminActivityId] }) }),
)

/**
 * One row per local calendar day: sleep, HRV, Body Battery, stress, resting HR,
 * respiration, weight. `raw` holds each endpoint's JSON for that day;
 * `payload` is the normalized `GarminDay` (server/services/garmin/normalize.ts).
 */
export const garminDaily = pgTable(
  'garmin_daily',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    entryDate: date('entry_date').notNull(),
    raw: jsonb('raw').$type<Record<string, unknown>>().notNull().default({}),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ garminDailyUnique: uniqueIndex('garmin_daily_unique').on(t.userId, t.entryDate) }),
)

export type GarminConfigRow = typeof garminConfig.$inferSelect
export type GarminActivityRow = typeof garminActivities.$inferSelect
export type GarminDailyRow = typeof garminDaily.$inferSelect
