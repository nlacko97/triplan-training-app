import { pgTable, text, timestamp, jsonb, serial, uniqueIndex, index } from 'drizzle-orm/pg-core'
import { user } from './auth'

/**
 * Per-activity durability metrics computed from intervals.icu streams
 * (server/services/durability). A cache: streams are fetched once, metrics
 * stored here, recomputed lazily when `algorithm_version` changes.
 *
 * `metrics` is a DurabilityRecord — either `{ status: 'ok', … }` or
 * `{ status: 'unavailable', reason }` (no HR / no power / no streams), so a
 * session without usable data isn't refetched on every request.
 */
export const activityDurability = pgTable(
  'activity_durability',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    sport: text('sport').notNull(),
    metrics: jsonb('metrics').$type<Record<string, unknown>>().notNull(),
    algorithmVersion: text('algorithm_version').notNull(),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    activityDurabilityUnique: uniqueIndex('activity_durability_unique').on(table.userId, table.externalId),
    activityDurabilityUser: index('activity_durability_user_idx').on(table.userId, table.sport),
  }),
)

export type ActivityDurability = typeof activityDurability.$inferSelect
