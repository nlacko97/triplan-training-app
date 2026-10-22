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
import { trainingPlans } from './plan'

/**
 * Weekly auto-review + reflow (server/services/review/**).
 *
 * `weekly_reviews` holds one deterministic review per (user, plan, week):
 * planned-vs-actual metrics and 3–5 plain-language findings. Written by the
 * `review:weekly` Nitro task (Sunday evening) and by POST /api/plan/review/run;
 * re-running upserts. Read back by the plan UI and — as compact adherence
 * signals — by the plan generator (Tier 3 personalisation).
 *
 * `plan_reflow_decisions` records what the athlete did with a mid-week reflow
 * proposal (applied / dismissed), keyed by the proposal signature so the same
 * proposal isn't shown again. Applied reflows point at the coach thread whose
 * coach_actions rows carry the before/after snapshots used for revert.
 */

export const weeklyReviews = pgTable(
  'weekly_reviews',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    planId: integer('plan_id')
      .notNull()
      .references(() => trainingPlans.id, { onDelete: 'cascade' }),
    weekNumber: integer('week_number').notNull(),
    weekStartDate: date('week_start_date').notNull(),
    metrics: jsonb('metrics').$type<Record<string, unknown>>().notNull().default({}),
    findings: jsonb('findings').$type<Array<Record<string, unknown>>>().notNull().default([]),
    source: text('source', { enum: ['scheduled', 'on_demand'] })
      .notNull()
      .default('on_demand'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    weeklyReviewUnique: uniqueIndex('weekly_reviews_unique').on(
      table.userId,
      table.planId,
      table.weekNumber,
    ),
    weeklyReviewRecent: index('weekly_reviews_user_week_start_idx').on(
      table.userId,
      table.weekStartDate,
    ),
  }),
)

export const planReflowDecisions = pgTable(
  'plan_reflow_decisions',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    planId: integer('plan_id')
      .notNull()
      .references(() => trainingPlans.id, { onDelete: 'cascade' }),
    weekNumber: integer('week_number').notNull(),
    signature: text('signature').notNull(),
    decision: text('decision', { enum: ['applied', 'dismissed'] }).notNull(),
    /** Coach thread holding the applied coach_actions (null for dismissals). */
    threadId: text('thread_id'),
    actionIds: jsonb('action_ids').$type<number[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    reflowDecisionUnique: uniqueIndex('plan_reflow_decisions_unique').on(
      table.userId,
      table.planId,
      table.weekNumber,
      table.signature,
    ),
  }),
)

export type WeeklyReviewRow = typeof weeklyReviews.$inferSelect
export type PlanReflowDecision = typeof planReflowDecisions.$inferSelect
