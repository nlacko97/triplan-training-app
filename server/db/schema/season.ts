import { pgTable, text, timestamp, serial, date, jsonb, numeric, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth'

/**
 * Season Wrapped (docs/plans/season-wrapped.md): a recap of a year (v1) or a
 * block. `data` holds the computed facts (deterministic, from activities,
 * records and the fitness series); `story` is the coach-written narrative
 * (cheap model, written only from `data`). Recomputed until the athlete shares
 * it; a shared recap is frozen so the public link never changes under them.
 *
 * `shareToken` makes `/wrapped/<token>` public. `shareOptions` is which
 * sections the public page shows; health data (HRV, sleep, resting HR, weight)
 * is never on it whatever the options say.
 */
export const seasonRecaps = pgTable(
  'season_recaps',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['year', 'block'] })
      .notNull()
      .default('year'),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    /** "2026", "Block B". */
    label: text('label').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    /** Bump when the shape of `data` changes; stale rows are recomputed. */
    dataVersion: text('data_version').notNull().default('1'),
    story: text('story'),
    model: text('model'),
    costUsd: numeric('cost_usd', { precision: 10, scale: 6 }),
    shareToken: text('share_token'),
    shareOptions: jsonb('share_options').$type<Record<string, boolean>>().notNull().default({}),
    sharedAt: timestamp('shared_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    seasonRecapsPeriod: uniqueIndex('season_recaps_user_period_idx').on(t.userId, t.kind, t.periodStart),
    seasonRecapsToken: uniqueIndex('season_recaps_share_token_idx').on(t.shareToken),
    seasonRecapsUser: index('season_recaps_user_idx').on(t.userId),
  }),
)

export type SeasonRecap = typeof seasonRecaps.$inferSelect
