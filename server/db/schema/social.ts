import { pgTable, text, timestamp, serial, integer, date, jsonb, index, uniqueIndex, primaryKey } from 'drizzle-orm/pg-core'
import { user } from './auth'
import { intervalsIcuWorkouts } from './sync'
import { planSessions } from './plan'
import type { PairStats } from '../../../shared/pairing'

/**
 * Friends v1 (docs/plans/friends-v1.md): mutual friendships, invite links,
 * a friends timeline with reactions, and shared sessions ("train with…").
 *
 * Privacy: health data (HRV, sleep, resting HR, cycle, notes, debriefs) is
 * never shared through any of these tables. What a friend sees of your
 * sessions is set per friendship, per side (`a_shares` / `b_shares`).
 */

export const FRIEND_SHARE_LEVELS = ['none', 'sessions', 'sessions_load'] as const
export type FriendShareLevel = (typeof FRIEND_SHARE_LEVELS)[number]

/**
 * One row per pair. `userA` < `userB` (string order) so a pair can't exist
 * twice; `requestedBy` says who asked. Declining or unfriending deletes the
 * row (it holds no history worth keeping).
 */
export const friendships = pgTable(
  'friendships',
  {
    id: serial('id').primaryKey(),
    userA: text('user_a')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userB: text('user_b')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    requestedBy: text('requested_by')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['pending', 'accepted'] })
      .notNull()
      .default('pending'),
    /** What user A lets user B see. */
    aShares: text('a_shares', { enum: FRIEND_SHARE_LEVELS }).notNull().default('sessions'),
    /** What user B lets user A see. */
    bShares: text('b_shares', { enum: FRIEND_SHARE_LEVELS }).notNull().default('sessions'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  },
  (t) => ({
    friendshipsPair: uniqueIndex('friendships_pair_idx').on(t.userA, t.userB),
    friendshipsB: index('friendships_user_b_idx').on(t.userB),
  }),
)

/**
 * Invite link (`/invite/<code>`). An existing user who opens it gets a friend
 * request to the inviter, accepted on the spot. With `email` set it also lets
 * that address sign up while sign-up is invite-only (SIGNUP_ALLOWED_EMAILS).
 */
export const friendInvites = pgTable(
  'friend_invites',
  {
    id: serial('id').primaryKey(),
    inviterId: text('inviter_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    code: text('code').notNull().unique(),
    /** Lower-cased. Null: a link for anyone who already has an account. */
    email: text('email'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedBy: text('used_by').references(() => user.id, { onDelete: 'set null' }),
    usedAt: timestamp('used_at', { withTimezone: true }),
  },
  (t) => ({
    friendInvitesInviter: index('friend_invites_inviter_idx').on(t.inviterId),
    friendInvitesEmail: index('friend_invites_email_idx').on(t.email),
  }),
)

/**
 * A reaction on a (friend's) activity: one per giver per activity, with a
 * (`kind`, see REACTION_KINDS in shared/friends.ts). The SQL table keeps its v1
 * name `activity_kudos`; everything above the database calls them reactions.
 */
export const activityReactions = pgTable(
  'activity_kudos',
  {
    workoutId: integer('workout_id')
      .notNull()
      .references(() => intervalsIcuWorkouts.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull().default('nod'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.workoutId, t.userId] }) }),
)

/**
 * "Train with…": one workout, several athletes. `spec` is a WorkoutSpec
 * (shared/workout/spec.ts) written in % of threshold, and `workoutText` is
 * what `checkWorkout` serialised from it, so each athlete's own zones resolve
 * the targets when it reaches their plan / watch.
 */
export const sharedSessions = pgTable(
  'shared_sessions',
  {
    id: serial('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    sport: text('sport').notNull(), // swim | bike | run (plan session type)
    title: text('title').notNull(),
    note: text('note'),
    /** Athlete-local date of the session. */
    date: date('date').notNull(),
    /** Free "HH:MM" meeting time, display only. */
    startTime: text('start_time'),
    location: text('location'),
    durationMin: integer('duration_min'),
    /** WorkoutSpec; null for an unstructured session ("easy long ride, coffee stop"). */
    spec: jsonb('spec').$type<Record<string, unknown>>(),
    workoutText: text('workout_text'),
    status: text('status', { enum: ['active', 'cancelled'] })
      .notNull()
      .default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    sharedSessionsOwner: index('shared_sessions_owner_idx').on(t.ownerId, t.date),
  }),
)

/**
 * Everyone on a shared session, the owner included (status 'accepted').
 * `planSessionId` is the session it dropped into that athlete's plan.
 */
export const sharedSessionParticipants = pgTable(
  'shared_session_participants',
  {
    sharedSessionId: integer('shared_session_id')
      .notNull()
      .references(() => sharedSessions.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['invited', 'accepted', 'declined'] })
      .notNull()
      .default('invited'),
    planSessionId: integer('plan_session_id').references(() => planSessions.id, { onDelete: 'set null' }),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.sharedSessionId, t.userId] }),
    sharedSessionParticipantsUser: index('shared_session_participants_user_idx').on(t.userId, t.status),
  }),
)

export const PAIR_STATUSES = ['together', 'suggested', 'apart', 'dismissed'] as const
export type PairStatus = (typeof PAIR_STATUSES)[number]

/**
 * Two friends' activities that were (or might have been) the same session.
 * Written by server/services/pairing/run.ts. workoutA < workoutB (row id order).
 * `apart` rows cache a negative result so streams aren't refetched.
 * `dismissed` (a person said "not together") and confirmed suggestions
 * (`confirmedBy` set) are never overwritten by the detector.
 * PRIVACY: stats are numbers only, never coordinates.
 */
export const activityPairs = pgTable(
  'activity_pairs',
  {
    id: serial('id').primaryKey(),
    workoutA: integer('workout_a')
      .notNull()
      .references(() => intervalsIcuWorkouts.id, { onDelete: 'cascade' }),
    workoutB: integer('workout_b')
      .notNull()
      .references(() => intervalsIcuWorkouts.id, { onDelete: 'cascade' }),
    userA: text('user_a')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userB: text('user_b')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    sport: text('sport').notNull(),
    status: text('status', { enum: PAIR_STATUSES }).notNull(),
    method: text('method', { enum: ['gps', 'time'] }).notNull(),
    /** Seconds within 100 m (gps) or wall-clock overlap (time). */
    togetherSec: integer('together_sec').notNull(),
    stats: jsonb('stats').$type<PairStats>().notNull(),
    algorithmVersion: integer('algorithm_version').notNull(),
    confirmedBy: text('confirmed_by').references(() => user.id, { onDelete: 'set null' }),
    dismissedBy: text('dismissed_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    activityPairsUnique: uniqueIndex('activity_pairs_unique').on(t.workoutA, t.workoutB),
    activityPairsA: index('activity_pairs_a_idx').on(t.workoutA),
    activityPairsB: index('activity_pairs_b_idx').on(t.workoutB),
  }),
)

export type Friendship = typeof friendships.$inferSelect
export type ActivityPair = typeof activityPairs.$inferSelect
export type FriendInvite = typeof friendInvites.$inferSelect
export type SharedSession = typeof sharedSessions.$inferSelect
export type SharedSessionParticipant = typeof sharedSessionParticipants.$inferSelect
