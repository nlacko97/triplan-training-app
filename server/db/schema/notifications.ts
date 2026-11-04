import { pgTable, text, timestamp, boolean, serial, jsonb, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth'

/**
 * Per-athlete notification choices. No row = defaults (all on). Email is the
 * only channel in v1; web push comes later and adds columns here.
 */
export const notificationPrefs = pgTable('notification_prefs', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  /**
   * Sunday re-plan (docs/plans/sunday-replan.md): draft next week on Sunday
   * evening and email it. Off = no draft and no email (for athletes who plan
   * their own weeks, e.g. through Claude + /api/mcp).
   */
  sundayReplan: boolean('sunday_replan').notNull().default(true),
  /** Friend requests and "train with…" invites (docs/plans/friends-v1.md). */
  friendEmail: boolean('friend_email').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Every notification we send, for dedupe ("one Sunday email per week") and
 * an in-app inbox later. `dedupeKey` is unique per user, e.g.
 * `sunday-replan:plan6:w12` or `friend-invite:shared42`.
 */
export const notificationLog = pgTable(
  'notification_log',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['sunday_replan', 'friend_request', 'shared_session_invite'] }).notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    channel: text('channel', { enum: ['email', 'in_app'] })
      .notNull()
      .default('email'),
    /** Link target and a short title, so an in-app inbox can render it. */
    payload: jsonb('payload').$type<{ title?: string; href?: string } & Record<string, unknown>>().notNull().default({}),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp('read_at', { withTimezone: true }),
  },
  (t) => ({
    notificationLogDedupe: uniqueIndex('notification_log_user_key_idx').on(t.userId, t.dedupeKey),
    notificationLogUser: index('notification_log_user_idx').on(t.userId, t.sentAt),
  }),
)

export type NotificationPrefs = typeof notificationPrefs.$inferSelect
