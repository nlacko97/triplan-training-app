import { pgTable, text, timestamp, jsonb, integer, serial, index } from 'drizzle-orm/pg-core'
import { user } from './auth'
import { trainingPlans } from './plan'

/**
 * AI coach: threads + messages + audited actions with preview→confirm→apply→rollback.
 * coach_actions is new in v3 (MIGRATION_SPEC.md §5) — makes plan-mutating AI safer.
 */

export const coachThreads = pgTable('coach_threads', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const coachThreadMessages = pgTable('coach_thread_messages', {
  id: text('id').primaryKey(),
  threadId: text('thread_id')
    .notNull()
    .references(() => coachThreads.id, { onDelete: 'cascade' }),
  role: text('role', { enum: ['user', 'assistant', 'system', 'tool'] }).notNull(),
  content: text('content').notNull(),
  meta: jsonb('meta').$type<Record<string, unknown> | null>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * One row per proposed coach action. `status` walks: `pending` (preview, never
 * applied) → `applied` → (optionally) `reverted`. `rejected` means policy
 * blocked it on creation; `failed` means apply raised mid-flight.
 *
 * `beforeSnapshot` / `afterSnapshot` capture the affected session row(s) so
 * revert is a deterministic restore without needing to re-run the engine.
 */
export const coachActions = pgTable(
  'coach_actions',
  {
    id: serial('id').primaryKey(),
    threadId: text('thread_id')
      .notNull()
      .references(() => coachThreads.id, { onDelete: 'cascade' }),
    messageId: text('message_id').references(() => coachThreadMessages.id, {
      onDelete: 'set null',
    }),
    planId: integer('plan_id').references(() => trainingPlans.id, { onDelete: 'cascade' }),
    actionType: text('action_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    preview: jsonb('preview').$type<Record<string, unknown> | null>(),
    status: text('status', {
      enum: ['pending', 'applied', 'reverted', 'rejected', 'failed'],
    })
      .notNull()
      .default('pending'),
    riskLevel: text('risk_level', { enum: ['low', 'medium', 'high'] }),
    policyEvaluation: jsonb('policy_evaluation').$type<Record<string, unknown> | null>(),
    appliedChange: jsonb('applied_change').$type<Record<string, unknown> | null>(),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    revertedAt: timestamp('reverted_at', { withTimezone: true }),
    beforeSnapshot: jsonb('before_snapshot').$type<Record<string, unknown> | null>(),
    afterSnapshot: jsonb('after_snapshot').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    coachActionsByThread: index('coach_actions_thread_created_idx').on(
      table.threadId,
      table.createdAt,
    ),
  }),
)

export const aiInsights = pgTable('ai_insights', {
  id: serial('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(), // 'plan', 'workout', 'weekly_summary' etc.
  scopeId: text('scope_id'), // e.g., workout external_id, or week_number
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export type CoachThread = typeof coachThreads.$inferSelect
export type CoachMessage = typeof coachThreadMessages.$inferSelect
export type CoachAction = typeof coachActions.$inferSelect
