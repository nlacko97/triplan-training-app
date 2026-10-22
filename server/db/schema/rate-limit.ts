import { pgTable, text, timestamp, serial, index } from 'drizzle-orm/pg-core'
import { user } from './auth'

/**
 * Postgres-backed sliding-window rate limiter (MIGRATION_SPEC.md §5).
 * Admin middleware bypasses inserts entirely.
 */
export const rateLimitEvents = pgTable(
  'rate_limit_events',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    key: text('key').notNull(), // e.g., 'coach_chat', 'plan_generate'
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    rateLimitLookup: index('rate_limit_lookup').on(table.userId, table.key, table.occurredAt),
  }),
)

export type RateLimitEvent = typeof rateLimitEvents.$inferSelect
