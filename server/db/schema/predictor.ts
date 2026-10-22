import { pgTable, text, timestamp, jsonb, serial, integer, real, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth'
import { races } from './plan'
import type { CourseProfile } from '../../services/predictor/types'

/**
 * Race-course profiles for the predictor (server/services/predictor).
 * One row per (race, leg): the parsed + simplified GPX elevation profile and
 * its headline totals. Races without a row fall back to a flat course at the
 * standard distance.
 */
export const raceCourses = pgTable(
  'race_courses',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    raceId: integer('race_id')
      .notNull()
      .references(() => races.id, { onDelete: 'cascade' }),
    leg: text('leg', { enum: ['bike', 'run'] }).notNull(),
    /** Simplified (distance, elevation) polyline + totals — see CourseProfile. */
    profile: jsonb('profile').$type<CourseProfile>().notNull(),
    distanceM: real('distance_m').notNull(),
    gainM: real('gain_m').notNull(),
    lossM: real('loss_m').notNull(),
    fileName: text('file_name'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    raceCourseUnique: uniqueIndex('race_courses_race_leg_unique').on(table.raceId, table.leg),
  }),
)

export type RaceCourse = typeof raceCourses.$inferSelect
