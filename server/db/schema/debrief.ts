import { pgTable, text, timestamp, jsonb, integer, serial, date, uniqueIndex, index } from 'drizzle-orm/pg-core'
import { user } from './auth'
import { coachNotes } from './notes'

/**
 * Post-activity debriefs. Sync queues one row per newly stored activity
 * (intervals or Garmin-projected, recent ones only); the debrief worker fills
 * `facts` (deterministic, from the coach tools) and `summary` (2-4 sentences
 * from the cheap model). The athlete's "how did it feel?" answer lives here too
 * (`feel_rpe`, `feel_note`): sync rewrites the activity payload, so it can't
 * live there. Keyed by the activity's external id like every activity link.
 *
 * status: queued → ready | failed (retried up to 3 attempts) | skipped.
 */
export const activityDebriefs = pgTable(
  'activity_debriefs',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    activityDate: date('activity_date').notNull(),
    sport: text('sport'),
    status: text('status', { enum: ['queued', 'ready', 'failed', 'skipped'] })
      .notNull()
      .default('queued'),
    facts: jsonb('facts').$type<Record<string, unknown> | null>(),
    summary: text('summary'),
    model: text('model'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    feelRpe: integer('feel_rpe'),
    feelNote: text('feel_note'),
    feelAt: timestamp('feel_at', { withTimezone: true }),
    /** Notebook note made from the athlete's answer, if they saved one. */
    noteId: integer('note_id').references(() => coachNotes.id, { onDelete: 'set null' }),
    dismissedAt: timestamp('dismissed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    activityDebriefUnique: uniqueIndex('activity_debriefs_unique').on(t.userId, t.externalId),
    activityDebriefStatus: index('activity_debriefs_status_idx').on(t.status, t.createdAt),
  }),
)

export type ActivityDebriefRow = typeof activityDebriefs.$inferSelect
