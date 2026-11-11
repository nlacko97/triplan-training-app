import { pgTable, text, timestamp, serial, boolean, date, index, primaryKey, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth'
import { LEARN_EVENT_KINDS } from '../../../shared/learn/schema'

/**
 * Learn measurement (knowledge-bank plan §8 "How to tell it's working").
 * Signed-in readers only; anonymous readers keep their answer in the browser.
 *
 * learn_feedback: one "Was this useful?" answer per athlete per article (latest wins).
 * learn_events: explainer opens and article reads, at most one row per athlete,
 * kind, ref and local day, so hovering a term ten times counts once.
 */
export const learnFeedback = pgTable(
  'learn_feedback',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    useful: boolean('useful').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.slug] }),
    learnFeedbackSlug: index('learn_feedback_slug_idx').on(t.slug),
  }),
)

export const learnEvents = pgTable(
  'learn_events',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: LEARN_EVENT_KINDS }).notNull(),
    /** Article slug (article_view) or glossary key (term_open). */
    ref: text('ref').notNull(),
    day: date('day').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    learnEventsOnce: uniqueIndex('learn_events_once_idx').on(t.userId, t.kind, t.ref, t.day),
    learnEventsKindDay: index('learn_events_kind_day_idx').on(t.kind, t.day),
  }),
)
