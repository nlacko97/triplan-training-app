import { sql } from 'drizzle-orm'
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
 * Plan & workouts. Per MIGRATION_SPEC.md §5:
 * - One active plan per user (enforced via partial unique index)
 * - Plan can target up to 3 races with A/B/C priority via plan_races
 */

export const races = pgTable('races', {
  id: serial('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  distance: text('distance', {
    enum: ['sprint', 'olympic', '70.3', 'ironman', 'custom'],
  }).notNull(),
  customDistances: jsonb('custom_distances').$type<{
    swimKm?: number
    bikeKm?: number
    runKm?: number
  } | null>(),
  raceDate: date('race_date').notNull(),
  location: text('location'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const trainingPlans = pgTable(
  'training_plans',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    weeksCount: integer('weeks_count').notNull(),
    status: text('status', { enum: ['active', 'archived'] })
      .notNull()
      .default('active'),
    generatedBy: text('generated_by', { enum: ['ai', 'manual'] })
      .notNull()
      .default('ai'),
    generationInput: jsonb('generation_input').$type<Record<string, unknown>>().notNull().default({}),
    generationMeta: jsonb('generation_meta').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // Enforces "single active plan per user" — partial unique on user_id WHERE status = 'active'.
    activePlanPerUser: uniqueIndex('training_plans_active_per_user')
      .on(table.userId)
      .where(sql`status = 'active'`),
  }),
)

export const planRaces = pgTable(
  'plan_races',
  {
    planId: integer('plan_id')
      .notNull()
      .references(() => trainingPlans.id, { onDelete: 'cascade' }),
    raceId: integer('race_id')
      .notNull()
      .references(() => races.id, { onDelete: 'cascade' }),
    priority: text('priority', { enum: ['A', 'B', 'C'] }).notNull(),
  },
  (table) => ({
    planRacePk: uniqueIndex('plan_races_pk').on(table.planId, table.raceId),
    // App-layer also enforces: ≤3 races per plan, exactly one 'A' race
  }),
)

export const planWeeks = pgTable(
  'plan_weeks',
  {
    id: serial('id').primaryKey(),
    planId: integer('plan_id')
      .notNull()
      .references(() => trainingPlans.id, { onDelete: 'cascade' }),
    weekNumber: integer('week_number').notNull(),
    phase: text('phase', {
      enum: ['base', 'build', 'peak', 'taper', 'race', 'recovery'],
    }).notNull(),
    targetLoad: integer('target_load'),
    focus: text('focus'),
    notes: text('notes'),
  },
  (table) => ({
    uniquePlanWeek: uniqueIndex('plan_weeks_plan_week_unique').on(table.planId, table.weekNumber),
  }),
)

export const planSessions = pgTable(
  'plan_sessions',
  {
    id: serial('id').primaryKey(),
    planId: integer('plan_id')
      .notNull()
      .references(() => trainingPlans.id, { onDelete: 'cascade' }),
    weekNumber: integer('week_number').notNull(),
    dayOfWeek: integer('day_of_week').notNull(), // 1=Mon … 7=Sun (ISO)
    sessionKey: text('session_key').notNull(),
    type: text('type').notNull(), // swim/bike/run/strength/brick/rest/test
    title: text('title').notNull(),
    description: text('description'),
    durationMin: integer('duration_min'),
    target: jsonb('target').$type<Record<string, unknown>>().notNull().default({}),
    scheduledDate: date('scheduled_date').notNull(),
    source: text('source', { enum: ['plan', 'custom'] })
      .notNull()
      .default('plan'),
  },
  (table) => ({
    planSessionLookup: index('plan_sessions_plan_week_idx').on(table.planId, table.weekNumber),
    planSessionDate: index('plan_sessions_scheduled_date_idx').on(table.scheduledDate),
  }),
)

/**
 * Captured before any coach-applied change for rollback (MIGRATION_SPEC.md §5).
 */
export const planSnapshots = pgTable('plan_snapshots', {
  id: serial('id').primaryKey(),
  planId: integer('plan_id')
    .notNull()
    .references(() => trainingPlans.id, { onDelete: 'cascade' }),
  takenAt: timestamp('taken_at', { withTimezone: true }).notNull().defaultNow(),
  reason: text('reason').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
})

export const sessionScheduleOverrides = pgTable(
  'session_schedule_overrides',
  {
    id: serial('id').primaryKey(),
    planId: integer('plan_id')
      .notNull()
      .references(() => trainingPlans.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key').notNull(),
    weekNumber: integer('week_number').notNull(),
    newDate: date('new_date').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    overrideUnique: uniqueIndex('session_overrides_unique').on(
      table.planId,
      table.sessionKey,
      table.weekNumber,
    ),
  }),
)

export const customWorkouts = pgTable(
  'custom_workouts',
  {
    id: serial('id').primaryKey(),
    planId: integer('plan_id')
      .notNull()
      .references(() => trainingPlans.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key').notNull(),
    weekNumber: integer('week_number').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    customWorkoutUnique: uniqueIndex('custom_workouts_unique').on(
      table.planId,
      table.sessionKey,
      table.weekNumber,
    ),
  }),
)

/**
 * A drafted week for a rolling plan (or any plan): sessions with checked
 * workout text, waiting for the athlete to accept. Accepting writes them to
 * plan_sessions (server/services/plan/weekDraft.ts). `source` says who drafted
 * it: the in-app fill or a coach (Claude over MCP).
 */
export const planWeekDrafts = pgTable(
  'plan_week_drafts',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    planId: integer('plan_id')
      .notNull()
      .references(() => trainingPlans.id, { onDelete: 'cascade' }),
    weekNumber: integer('week_number').notNull(),
    status: text('status', { enum: ['draft', 'accepted', 'discarded'] })
      .notNull()
      .default('draft'),
    source: text('source', { enum: ['app', 'coach'] })
      .notNull()
      .default('app'),
    /** What the athlete told the fill about this week (free text). */
    context: text('context'),
    rationale: text('rationale'),
    sessions: jsonb('sessions').$type<Record<string, unknown>[]>().notNull().default([]),
    summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
    model: text('model'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  },
  (table) => ({
    draftLookup: index('plan_week_drafts_plan_week_idx').on(table.planId, table.weekNumber),
  }),
)

export type Race = typeof races.$inferSelect
export type TrainingPlan = typeof trainingPlans.$inferSelect
export type PlanWeek = typeof planWeeks.$inferSelect
export type PlanSession = typeof planSessions.$inferSelect
export type PlanWeekDraft = typeof planWeekDrafts.$inferSelect
