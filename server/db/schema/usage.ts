import { pgTable, serial, text, integer, timestamp, index } from 'drizzle-orm/pg-core'
import { user } from './auth'

export const aiUsageLog = pgTable(
  'ai_usage_log',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    feature: text('feature').notNull(), // 'plan_outline' | 'plan_sessions' | 'coach'
    model: text('model').notNull(),
    promptTokens: integer('prompt_tokens'),
    completionTokens: integer('completion_tokens'),
    totalTokens: integer('total_tokens'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    aiUsageUserIdx: index('ai_usage_user_idx').on(table.userId, table.createdAt),
  }),
)

export type AiUsageLog = typeof aiUsageLog.$inferSelect
