import { pgTable, text, timestamp, serial, index } from 'drizzle-orm/pg-core'
import { user } from './auth'

/**
 * Consents the athlete gave, one row per grant, kept as evidence (Garmin can ask
 * for proof, agreement §15.7). Withdrawing sets `withdrawn_at`; the row stays.
 * The active consent is the newest row of a kind with `withdrawn_at` null and
 * the current `policy_version` (shared/consent.ts).
 */
export const userConsents = pgTable(
  'user_consents',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['garmin_ai'] }).notNull(),
    policyVersion: text('policy_version').notNull(),
    /** Where it was given: the Garmin connect form, the Settings switch, or an in-app prompt. */
    source: text('source', { enum: ['garmin_connect', 'settings', 'prompt'] }).notNull(),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (t) => ({
    userKind: index('user_consents_user_kind_idx').on(t.userId, t.kind),
  }),
)

export type UserConsentRow = typeof userConsents.$inferSelect
