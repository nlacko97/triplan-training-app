import { pgTable, text, timestamp, date, serial, index } from 'drizzle-orm/pg-core'
import { user } from './auth'
import { NOTE_KINDS, NOTE_SOURCES, NOTE_STATUSES } from '../../../shared/schemas/notes'

/**
 * The athlete notebook ("What my coach knows"): durable facts a coach should
 * carry between conversations: test results, calibrations, injuries,
 * preferences, constraints, agreed plans, the external coach's programme and
 * goals. Read by the coach tools (`get_notes`) and edited in Settings.
 *
 * `source`: 'user' (typed in Settings), 'coach' (a coach proposal the athlete
 * accepted), 'import' (seeded from earlier notes). Rows are archived, never
 * hard-deleted, so the history of what the coach was told survives.
 * `expires_at` lets short-lived notes (a week plan, a niggle) drop out of the
 * coach's context without anyone archiving them.
 */
export const coachNotes = pgTable(
  'coach_notes',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: NOTE_KINDS }).notNull(),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    /** Day the fact became true (test date, injury onset, plan week start). */
    effectiveDate: date('effective_date'),
    /** After this day the note is treated as expired (still listed, not fed to the coach). */
    expiresAt: date('expires_at'),
    source: text('source', { enum: NOTE_SOURCES }).notNull().default('user'),
    status: text('status', { enum: NOTE_STATUSES }).notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    coachNotesUser: index('coach_notes_user_status_idx').on(t.userId, t.status, t.kind),
  }),
)

export type CoachNoteRow = typeof coachNotes.$inferSelect
