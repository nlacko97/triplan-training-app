import { pgTable, text, timestamp, serial, integer, jsonb, index, primaryKey } from 'drizzle-orm/pg-core'
import { user } from './auth'
import {
  FEATURE_CATEGORIES,
  FEATURE_EFFORTS,
  FEATURE_STATUSES,
  FEATURE_VISIBILITIES,
  COMMENT_KINDS,
  type FeatureEvidence,
} from '../../../shared/schemas/features'

/**
 * Feature wall (/admin/features): ideas we may build, with upvotes and
 * comments. Admin-only today; `visibility = 'public'` is the switch for opening
 * a card to every athlete later.
 *
 * `evidence` is the research behind a card (finding + source + how far to trust
 * it). `slug` is stable so the seed script can re-run without duplicating.
 * Ideas are never hard-deleted from the UI: park them (`status = 'parked'`).
 */
export const featureIdeas = pgTable(
  'feature_ideas',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    pitch: text('pitch').notNull(),
    body: text('body').notNull().default(''),
    category: text('category', { enum: FEATURE_CATEGORIES }).notNull().default('coaching'),
    status: text('status', { enum: FEATURE_STATUSES }).notNull().default('idea'),
    effort: text('effort', { enum: FEATURE_EFFORTS }),
    visibility: text('visibility', { enum: FEATURE_VISIBILITIES }).notNull().default('admin'),
    evidence: jsonb('evidence').$type<FeatureEvidence[]>().notNull().default([]),
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    featureIdeasStatus: index('feature_ideas_status_idx').on(t.status, t.visibility),
  }),
)

export const featureVotes = pgTable(
  'feature_votes',
  {
    ideaId: integer('idea_id')
      .notNull()
      .references(() => featureIdeas.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.ideaId, t.userId] }) }),
)

export const featureComments = pgTable(
  'feature_comments',
  {
    id: serial('id').primaryKey(),
    ideaId: integer('idea_id')
      .notNull()
      .references(() => featureIdeas.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: COMMENT_KINDS }).notNull().default('comment'),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    featureCommentsIdea: index('feature_comments_idea_idx').on(t.ideaId, t.createdAt),
  }),
)

export type FeatureIdeaRow = typeof featureIdeas.$inferSelect
export type FeatureCommentRow = typeof featureComments.$inferSelect
