import {
  pgTable,
  text,
  timestamp,
  jsonb,
  integer,
  serial,
  date,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core'
import { user } from './auth'

/**
 * Workout builder. `workout_library` holds the athlete's saved text workouts
 * (intervals.icu syntax), which get scheduled into the active plan as custom
 * sessions. `workout_pushes` remembers what was last sent to the intervals.icu
 * calendar per event, so the UI can show "on intervals" / "changed since push"
 * and deleting a session can remove its event.
 */

export const workoutLibrary = pgTable(
  'workout_library',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sport: text('sport', { enum: ['run', 'bike'] }).notNull(),
    /** The workout in intervals.icu text syntax. */
    text: text('text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    workoutLibraryUser: index('workout_library_user_idx').on(table.userId),
  }),
)

export type WorkoutPushDiff = { path: string; field: string; ours: unknown; theirs: unknown }

export const workoutPushes = pgTable(
  'workout_pushes',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Our idempotency key on the intervals event (`triplan-{plan}-w{week}-{key}`). */
    externalId: text('external_id').notNull(),
    intervalsEventId: integer('intervals_event_id'),
    eventDate: date('event_date').notNull(),
    /** Hash of what was sent (date, type, name, description) to detect later edits. */
    contentHash: text('content_hash').notNull(),
    /** Differences between our parse and intervals' parse of the pushed text. */
    parseDiffs: jsonb('parse_diffs').$type<WorkoutPushDiff[]>().notNull().default([]),
    /** intervals' own numbers for the event, for display. */
    intervalsLoad: integer('intervals_load'),
    intervalsMovingTime: integer('intervals_moving_time'),
    pushedAt: timestamp('pushed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    workoutPushUnique: uniqueIndex('workout_pushes_user_external_unique').on(table.userId, table.externalId),
  }),
)

export type WorkoutLibraryRow = typeof workoutLibrary.$inferSelect
export type WorkoutPushRow = typeof workoutPushes.$inferSelect

/**
 * Which planned (pushed / scheduled) workout an activity fulfilled. One live
 * link per activity. `source`: `paired` = intervals.icu's own pairing
 * (activity.paired_event_id), `matched` = same day + sport + duration,
 * `manual` = chosen by the athlete. Unlinking tombstones the row
 * (`deleted_reason = 'user'`) so auto-linking never re-creates it.
 *
 * The planned text is snapshotted: the library workout or plan session may be
 * edited later, but the comparison must show what was actually sent to the watch.
 */
export const activityWorkoutLinks = pgTable(
  'activity_workout_links',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** intervals.icu activity id (`i197678860`), never the row id. */
    activityExternalId: text('activity_external_id').notNull(),
    source: text('source', { enum: ['paired', 'matched', 'manual'] }).notNull(),
    /** The planned item's key: a push external_id (`triplan-…`), or `intervals-event-{id}`. */
    plannedExternalId: text('planned_external_id').notNull(),
    intervalsEventId: integer('intervals_event_id'),
    plannedDate: date('planned_date'),
    sport: text('sport', { enum: ['run', 'bike'] }).notNull(),
    title: text('title').notNull(),
    workoutText: text('workout_text').notNull(),
    libraryWorkoutId: integer('library_workout_id'),
    planId: integer('plan_id'),
    weekNumber: integer('week_number'),
    sessionKey: text('session_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedReason: text('deleted_reason', { enum: ['user'] }),
  },
  (table) => ({
    linkActivityUnique: uniqueIndex('activity_workout_links_activity_unique').on(table.userId, table.activityExternalId),
    linkPlanned: index('activity_workout_links_planned_idx').on(table.userId, table.plannedExternalId),
  }),
)

export type ActivityWorkoutLinkRow = typeof activityWorkoutLinks.$inferSelect
