import { pgTable, text, timestamp, jsonb, integer, serial, date, boolean, uniqueIndex, index } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { user } from './auth'

/**
 * intervals.icu integration. Credentials live per-user; workouts + wellness are
 * cached locally so the UI keeps working when the upstream is down. sync_jobs
 * gives observability into runs (new in v3, MIGRATION_SPEC.md §5).
 */

export const intervalsIcuConfig = pgTable('intervals_icu_config', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  athleteId: text('athlete_id'),
  // TODO(phase-0): credentials should be encrypted at rest before any prod deploy.
  apiKeyEncrypted: text('api_key_encrypted'),
  connected: boolean('connected').notNull().default(false),
  lastSync: timestamp('last_sync', { withTimezone: true }),
  syncStatus: text('sync_status').notNull().default('disconnected'),
  syncError: text('sync_error'),
  athleteInfo: jsonb('athlete_info').$type<Record<string, unknown> | null>(),
  // IANA zone from the intervals.icu athlete profile (e.g. 'Europe/Bucharest').
  // Used to compute "today" and sync windows in the athlete's local time.
  timezone: text('timezone'),
  syncSettings: jsonb('sync_settings').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const intervalsIcuWorkouts = pgTable(
  'intervals_icu_workouts',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    // Where the row came from. 'garmin' rows are projected from garmin_activities
    // (server/services/garmin/project.ts) for athletes without intervals.icu;
    // their external_id is `g<garminActivityId>` and `raw` is null.
    source: text('source', { enum: ['intervals', 'garmin'] }).notNull().default('intervals'),
    workoutDate: date('workout_date'),
    sportType: text('sport_type'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    // Untouched intervals.icu activity JSON so normalizer fixes can be
    // replayed (server/scripts/renormalize.ts). Null for rows synced before
    // raw capture existed.
    raw: jsonb('raw').$type<Record<string, unknown> | null>(),
    // Device summary parsed from the original FIT file (watch ascent/descent,
    // timer vs elapsed). intervals' own elevation gain over-reads flat runs 2-3×,
    // so the normalizer prefers this. `{ status: 'unavailable' }` = tried, no FIT.
    fitSummary: jsonb('fit_summary').$type<Record<string, unknown> | null>(),
    // Track correction for runs on a 400 m track (shared/track/fix.ts TrackFix):
    // laps counted around the oval × the lane length, because wrist GPS reads a
    // track 5-15% long. Also the verdict for runs that are not on a track, so
    // each run is analysed once. Null = not analysed yet.
    trackFix: jsonb('track_fix').$type<Record<string, unknown> | null>(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
    // Tombstone. Set when the user deletes the activity, or when intervals.icu
    // stops returning it inside a sync window. Sync never clears it, so a
    // deleted row can't be resurrected. Readers must filter via liveWorkouts().
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedReason: text('deleted_reason', { enum: ['user', 'upstream'] }),
  },
  (table) => ({
    intervalsIcuWorkoutUnique: uniqueIndex('intervals_icu_workouts_unique').on(
      table.userId,
      table.externalId,
    ),
  }),
)

export const intervalsIcuWellness = pgTable(
  'intervals_icu_wellness',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    entryDate: date('entry_date').notNull(),
    // 'garmin' = projected from garmin_daily (Garmin-only athletes), see intervals_icu_workouts.source.
    source: text('source', { enum: ['intervals', 'garmin'] }).notNull().default('intervals'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    // Untouched intervals.icu wellness JSON (see intervals_icu_workouts.raw).
    raw: jsonb('raw').$type<Record<string, unknown> | null>(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    intervalsIcuWellnessUnique: uniqueIndex('intervals_icu_wellness_unique').on(
      table.userId,
      table.entryDate,
    ),
  }),
)

export const syncJobs = pgTable(
  'sync_jobs',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    status: text('status', {
      enum: ['queued', 'running', 'succeeded', 'failed'],
    })
      .notNull()
      .default('queued'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    error: text('error'),
    stats: jsonb('stats').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // Per-user sync lock: at most one 'running' job per user and type. A
    // second insert (manual sync racing the cron) hits this and backs off.
    syncJobsOneRunning: uniqueIndex('sync_jobs_one_running')
      .on(table.userId, table.type)
      .where(sql`${table.status} = 'running'`),
  }),
)

/**
 * Plan ↔ synced-workout matches. Owns reconciliation state (recon-v1.2.0 port).
 */
export const reconciliationMatches = pgTable(
  'reconciliation_matches',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    // Scopes the row to one plan: LLM session keys (`sat_long_ride`) recur
    // across plans, so (userId, sessionKey) alone leaks state between them.
    planId: integer('plan_id').notNull(),
    sessionKey: text('session_key').notNull(),
    weekNumber: integer('week_number'),
    status: text('status', {
      enum: ['matched_auto', 'matched_review', 'unmatched', 'manual_locked'],
    }).notNull(),
    confidence: integer('confidence'), // 0..1000
    primaryWorkoutId: text('primary_workout_id'),
    secondaryWorkoutId: text('secondary_workout_id'),
    candidateWorkoutIds: jsonb('candidate_workout_ids').$type<string[]>().notNull().default([]),
    reasonCodes: jsonb('reason_codes').$type<string[]>().notNull().default([]),
    algorithmVersion: text('algorithm_version'),
    matchedAt: timestamp('matched_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    reconMatchUnique: uniqueIndex('recon_match_plan_unique').on(
      table.userId,
      table.planId,
      table.sessionKey,
    ),
  }),
)

/**
 * Tasks generated by the reconciliation engine when human input is needed —
 * confirm a low-confidence match, supply an RPE for an auto-match, or confirm
 * a skip on an unmatched past session.
 */
export const reconciliationTasks = pgTable(
  'reconciliation_tasks',
  {
    // `p${planId}:${engineTaskId}` — namespaced so recurring session keys
    // can't collide across plans/users (server/services/reconcile/ids.ts).
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    planId: integer('plan_id').notNull(),
    sessionKey: text('session_key').notNull(),
    type: text('type', { enum: ['review_match', 'missing_rpe', 'confirm_skip'] }).notNull(),
    status: text('status', { enum: ['open', 'resolved', 'dismissed'] }).notNull().default('open'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (table) => ({
    reconTaskUser: uniqueIndex('recon_task_user_unique').on(table.userId, table.id),
    // Already in the DB via 0004_reconciliation_tasks.sql; declared here so the
    // TS schema matches it.
    reconTaskOpen: index('recon_task_open_idx').on(table.userId, table.status),
  }),
)

export type IntervalsIcuConfig = typeof intervalsIcuConfig.$inferSelect
export type IntervalsIcuWorkout = typeof intervalsIcuWorkouts.$inferSelect
export type SyncJob = typeof syncJobs.$inferSelect
