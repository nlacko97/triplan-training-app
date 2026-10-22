import { pgTable, serial, text, integer, timestamp, index, doublePrecision } from 'drizzle-orm/pg-core'
import { user } from './auth'

export const aiUsageLog = pgTable(
  'ai_usage_log',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    feature: text('feature').notNull(), // 'plan' | 'coach_chat' | 'coach_debrief' | 'insights' (legacy: 'coach')
    model: text('model').notNull(),
    promptTokens: integer('prompt_tokens'),
    completionTokens: integer('completion_tokens'),
    totalTokens: integer('total_tokens'),
    /** Prompt tokens served from OpenAI's prompt cache (billed at the cached rate). */
    cachedTokens: integer('cached_tokens'),
    /** Reasoning tokens (already included in completionTokens). */
    reasoningTokens: integer('reasoning_tokens'),
    /** List-price cost at log time (server/utils/ai-pricing.ts). Null for unpriced models. */
    costUsd: doublePrecision('cost_usd'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    aiUsageUserIdx: index('ai_usage_user_idx').on(table.userId, table.createdAt),
  }),
)

export type AiUsageLog = typeof aiUsageLog.$inferSelect
