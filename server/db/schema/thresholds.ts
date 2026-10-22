import { pgTable, text, timestamp, jsonb, real, serial, index } from 'drizzle-orm/pg-core'
import { user } from './auth'

/**
 * Detected-threshold suggestions (server/services/thresholds). A nightly pass
 * compares evidence from recent training against the stored FTP / CSS / run
 * threshold pace / LTHR and proposes a change when the gap is material.
 *
 * `metric` is one of 'ftp' | 'css' | 'run_threshold_pace' | 'lthr'.
 * Units: watts, sec/100m, sec/km, bpm. `current_value` is null when the athlete
 * has nothing stored. `evidence` is a ThresholdEvidence (activities, efforts,
 * method, flags). A rejected row suppresses re-proposing a similar value.
 */
export const thresholdSuggestions = pgTable(
  'threshold_suggestions',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    metric: text('metric', { enum: ['ftp', 'css', 'run_threshold_pace', 'lthr'] }).notNull(),
    currentValue: real('current_value'),
    proposedValue: real('proposed_value').notNull(),
    confidence: text('confidence', { enum: ['high', 'medium', 'low'] }).notNull(),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status', { enum: ['pending', 'accepted', 'rejected'] }).notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (table) => ({
    thresholdSuggestionsUser: index('threshold_suggestions_user_idx').on(table.userId, table.status, table.metric),
  }),
)

export type ThresholdSuggestionRow = typeof thresholdSuggestions.$inferSelect
