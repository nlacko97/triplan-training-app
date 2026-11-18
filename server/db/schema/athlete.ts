import { pgTable, text, timestamp, jsonb, integer, serial, date, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth'
import type { ZoneBand } from '../../../shared/schemas/zones'

/**
 * Athlete-level data: profile (demographics), metrics (FTP/CSS/threshold), testing history.
 * JSONB payloads keep schema flexibility while v3 stabilizes.
 */

export const athleteProfiles = pgTable('athlete_profiles', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  payload: jsonb('payload')
    .$type<{
      gender?: 'male' | 'female' | 'unspecified' | null
      dateOfBirth?: string | null
      heightCm?: number | null
      weightKg?: number | null
      maxHr?: number | null
      sportsBackground?: string | null
      identityText?: string | null
      contextText?: string | null
      /**
       * Where the morning brief's weather comes from. 'activity' = rounded
       * (0.1°, ~10 km) start of a recent outdoor session; 'manual' = a place the
       * athlete picked in Settings. Never shown to anyone else.
       */
      weatherPlace?: { lat: number; lon: number; label: string; source: 'manual' | 'activity' } | null
      /** Usual track lane (1-8): the lane last picked for a track run (services/track). */
      trackLane?: number | null
    }>()
    .notNull()
    .default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const athleteMetrics = pgTable('athlete_metrics', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  payload: jsonb('payload')
    .$type<{
      ftpWatts?: number | null
      ftpTestDate?: string | null
      ftpTestType?: 'ramp' | '20min' | 'mmp' | 'estimate' | null
      cssSecondsPer100m?: number | null
      cssTestDate?: string | null
      run5kSeconds?: number | null
      run10kSeconds?: number | null
      thresholdPacePerKmSeconds?: number | null
      easyPacePerKmSeconds?: number | null
      maxHr?: number | null
      // Derived zone snapshots (auto-recomputed when thresholds change).
      // Each zone is { name, low, high }. Units: watts for power, seconds/km for
      // pace (low = faster, high = slower), bpm for HR.
      powerZones?: ZoneBand[] | null
      paceZones?: ZoneBand[] | null
      hrZones?: ZoneBand[] | null
    }>()
    .notNull()
    .default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const testingHistory = pgTable('testing_history', {
  id: serial('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  testType: text('test_type').notNull(),
  value: integer('value').notNull(),
  unit: text('unit').notNull(),
  notes: text('notes'),
  testedAt: timestamp('tested_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Thresholds as they were on a date, so historic training load is computed with
 * the FTP / LTHR / threshold pace in force at the time (a new run threshold must
 * not rewrite last spring's loads). Fields are carried forward: a row only needs
 * the values that changed. Read through `server/services/load/thresholds.ts`.
 *
 * Sources: 'intervals' (per-activity snapshots intervals.icu stored),
 * 'garmin' (Garmin HR zone setup), 'metrics' (Settings → Metrics edits),
 * 'manual'.
 */
export const athleteThresholdHistory = pgTable(
  'athlete_threshold_history',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    effectiveDate: date('effective_date').notNull(),
    payload: jsonb('payload').$type<ThresholdValues>().notNull(),
    source: text('source').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    athleteThresholdHistoryUnique: uniqueIndex('athlete_threshold_history_unique').on(
      t.userId,
      t.effectiveDate,
      t.source,
    ),
  }),
)

/** Threshold values that drive training load. All optional; missing = carried forward. */
export type ThresholdValues = {
  ftpWatts?: number | null
  /** Run threshold speed, seconds per km. */
  runThresholdSecPerKm?: number | null
  /** Swim CSS, seconds per 100 m. */
  swimCssSecPer100m?: number | null
  /** Lactate threshold HR per sport family; `default` covers anything unlisted. */
  lthr?: { run?: number | null; bike?: number | null; swim?: number | null; default?: number | null } | null
  restingHr?: number | null
  maxHr?: number | null
}

export type AthleteProfile = typeof athleteProfiles.$inferSelect
export type AthleteMetrics = typeof athleteMetrics.$inferSelect
export type TestingHistoryRow = typeof testingHistory.$inferSelect
