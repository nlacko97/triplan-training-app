import { pgTable, text, timestamp, boolean, serial, integer, jsonb, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth'

/**
 * Per-athlete notification choices. No row = defaults (all on except the
 * morning brief). Email kinds also go to subscribed phones; the push_* kinds
 * are phone-only (server/services/notifications/send.ts → KINDS).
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
  /**
   * Morning brief (server/services/morningBrief/): one email a day with today's
   * session, readiness, the weather for it and one thing to watch. Opt-in.
   */
  morningBrief: boolean('morning_brief').notNull().default(false),
  /** Latest local hour the brief goes out; it goes earlier when last night's sleep has synced. */
  morningBriefHour: integer('morning_brief_hour').notNull().default(7),
  /*
   * Push-only nudges (docs/plans/notifications-v2.md). They only ever reach a
   * device the athlete turned phone notifications on for, so they default on.
   */
  /** "How did it feel?" right after a session, while it's fresh. */
  pushFeelPrompt: boolean('push_feel_prompt').notNull().default(true),
  /** A new FTP / CSS / threshold pace / LTHR estimate to review. */
  pushThresholds: boolean('push_thresholds').notNull().default(true),
  /** Evening check: tomorrow's session isn't on the watch, or changed since it was sent. */
  pushWatchCheck: boolean('push_watch_check').notNull().default(true),
  /** Recovery turned amber/red after the morning brief went out (late sleep sync). */
  pushReadiness: boolean('push_readiness').notNull().default(true),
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
    kind: text('kind', {
      enum: [
        'sunday_replan',
        'friend_request',
        'shared_session_invite',
        'morning_brief',
        'feel_prompt',
        'threshold_change',
        'watch_check',
        'readiness_drop',
      ],
    }).notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    /** `email` = email (+ push when subscribed), `push` = push-only nudge. */
    channel: text('channel', { enum: ['email', 'in_app', 'push'] })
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

/**
 * Web push subscriptions, one per device/browser (server/services/notifications/push.ts).
 * A subscription is the athlete's opt-in for that device: `notify()` sends every
 * notification it emails to these too. Rows are deleted when the push service
 * says the endpoint is gone (404/410) or the athlete turns push off on that device.
 */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    /** Short device hint for Settings ("iPhone · Safari"), never the full UA string. */
    deviceLabel: text('device_label'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSentAt: timestamp('last_sent_at', { withTimezone: true }),
  },
  (t) => ({
    pushSubscriptionEndpoint: uniqueIndex('push_subscriptions_endpoint_idx').on(t.endpoint),
    pushSubscriptionUser: index('push_subscriptions_user_idx').on(t.userId),
  }),
)

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect
