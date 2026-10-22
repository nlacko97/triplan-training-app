import {
  pgTable,
  text,
  timestamp,
  jsonb,
  integer,
  serial,
  date,
  uniqueIndex,
  boolean,
} from 'drizzle-orm/pg-core'
import { user } from './auth'
import { trainingPlans } from './plan'

export const sessionLogs = pgTable(
  'session_logs',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    planId: integer('plan_id').references(() => trainingPlans.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key').notNull(),
    weekNumber: integer('week_number').notNull(),
    sessionDate: date('session_date'),
    sessionType: text('session_type'),
    completed: boolean('completed').notNull().default(false),
    skipped: boolean('skipped').notNull().default(false),
    actualDurationMin: integer('actual_duration_min'),
    rpe: integer('rpe'),
    notes: text('notes'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sessionLogUnique: uniqueIndex('session_logs_unique').on(
      table.userId,
      table.sessionKey,
      table.weekNumber,
    ),
  }),
)

export const weeklyCheckins = pgTable(
  'weekly_checkins',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    planId: integer('plan_id').references(() => trainingPlans.id, { onDelete: 'cascade' }),
    weekNumber: integer('week_number').notNull(),
    sleep: integer('sleep'),
    soreness: integer('soreness'),
    motivation: integer('motivation'),
    comments: text('comments'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    checkinAt: timestamp('checkin_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    weeklyCheckinUnique: uniqueIndex('weekly_checkins_unique').on(table.userId, table.weekNumber),
  }),
)

export const raceResults = pgTable('race_results', {
  id: serial('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  raceId: integer('race_id'),
  raceName: text('race_name').notNull(),
  raceDate: date('race_date').notNull(),
  distance: text('distance'),
  finishSeconds: integer('finish_seconds'),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export type SessionLog = typeof sessionLogs.$inferSelect
export type WeeklyCheckin = typeof weeklyCheckins.$inferSelect
