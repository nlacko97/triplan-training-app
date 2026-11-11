import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import type { FeatureIdeaRow } from '../../db/schema/features'
import {
  slugify,
  type ApiFeature,
  type ApiFeatureComment,
  type ApiFeatureDetail,
  type FeatureCommentInput,
  type FeatureCreateInput,
  type FeatureUpdateInput,
  type FeatureVisibility,
} from '~~/shared/schemas/features'

/**
 * Feature wall CRUD. Admins pass `adminView: true` and see every card;
 * everyone else passes `false` and only sees `visibility = 'public'` cards.
 */

type Author = { id: string; name: string } | null

function toApi(
  row: FeatureIdeaRow,
  author: Author,
  votes: number,
  voted: boolean,
  comments: { comment: number; addition: number; concern: number },
): ApiFeature {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    pitch: row.pitch,
    body: row.body,
    category: row.category,
    status: row.status,
    effort: row.effort,
    visibility: row.visibility,
    evidence: row.evidence,
    votes,
    voted,
    commentCount: comments.comment + comments.addition + comments.concern,
    additionCount: comments.addition,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    author,
  }
}

export async function listFeatures(userId: string, opts: { adminView: boolean }): Promise<ApiFeature[]> {
  const db = useDb()
  const I = schema.featureIdeas
  const rows = await db
    .select({ idea: I, authorId: schema.user.id, authorName: schema.user.name })
    .from(I)
    .leftJoin(schema.user, eq(I.authorId, schema.user.id))
    .where(opts.adminView ? undefined : eq(I.visibility, 'public'))
    .orderBy(desc(I.updatedAt), desc(I.createdAt))
  if (!rows.length) return []
  const ids = rows.map((r) => r.idea.id)

  const [voteRows, mineRows, commentRows] = await Promise.all([
    db
      .select({ ideaId: schema.featureVotes.ideaId, n: count() })
      .from(schema.featureVotes)
      .where(inArray(schema.featureVotes.ideaId, ids))
      .groupBy(schema.featureVotes.ideaId),
    db
      .select({ ideaId: schema.featureVotes.ideaId })
      .from(schema.featureVotes)
      .where(and(eq(schema.featureVotes.userId, userId), inArray(schema.featureVotes.ideaId, ids))),
    db
      .select({ ideaId: schema.featureComments.ideaId, kind: schema.featureComments.kind, n: count() })
      .from(schema.featureComments)
      .where(inArray(schema.featureComments.ideaId, ids))
      .groupBy(schema.featureComments.ideaId, schema.featureComments.kind),
  ])
  const votes = new Map(voteRows.map((r) => [r.ideaId, r.n]))
  const mine = new Set(mineRows.map((r) => r.ideaId))
  const comments = new Map<number, { comment: number; addition: number; concern: number }>()
  for (const r of commentRows) {
    const c = comments.get(r.ideaId) ?? { comment: 0, addition: 0, concern: 0 }
    c[r.kind] = r.n
    comments.set(r.ideaId, c)
  }
  return rows.map((r) =>
    toApi(
      r.idea,
      r.authorId ? { id: r.authorId, name: r.authorName ?? '' } : null,
      votes.get(r.idea.id) ?? 0,
      mine.has(r.idea.id),
      comments.get(r.idea.id) ?? { comment: 0, addition: 0, concern: 0 },
    ),
  )
}

export async function getFeature(
  userId: string,
  id: number,
  opts: { adminView: boolean },
): Promise<ApiFeatureDetail | null> {
  const db = useDb()
  const feature = (await listFeatures(userId, opts)).find((f) => f.id === id)
  if (!feature) return null
  const C = schema.featureComments
  const rows = await db
    .select({ c: C, name: schema.user.name })
    .from(C)
    .innerJoin(schema.user, eq(C.userId, schema.user.id))
    .where(eq(C.ideaId, id))
    .orderBy(asc(C.createdAt))
  const comments: ApiFeatureComment[] = rows.map((r) => ({
    id: r.c.id,
    kind: r.c.kind,
    body: r.c.body,
    createdAt: r.c.createdAt.toISOString(),
    author: { id: r.c.userId, name: r.name },
    mine: r.c.userId === userId,
  }))
  return { ...feature, comments }
}

/** Mark a card as just touched so it floats to the top of the wall (sorted by `updated_at`). */
async function touch(ideaId: number) {
  await useDb().update(schema.featureIdeas).set({ updatedAt: new Date() }).where(eq(schema.featureIdeas.id, ideaId))
}

/** A slug nobody uses yet: "title", "title-2", … */
async function freeSlug(title: string): Promise<string> {
  const base = slugify(title)
  const taken = await useDb()
    .select({ slug: schema.featureIdeas.slug })
    .from(schema.featureIdeas)
    .where(sql`${schema.featureIdeas.slug} like ${base + '%'}`)
  const used = new Set(taken.map((t) => t.slug))
  if (!used.has(base)) return base
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`
}

export async function createFeature(
  userId: string,
  input: FeatureCreateInput,
  visibility: FeatureVisibility = 'admin',
): Promise<number> {
  const [row] = await useDb()
    .insert(schema.featureIdeas)
    .values({
      slug: await freeSlug(input.title),
      title: input.title,
      pitch: input.pitch,
      body: input.body,
      category: input.category,
      effort: input.effort ?? null,
      evidence: input.evidence,
      visibility,
      authorId: userId,
    })
    .returning({ id: schema.featureIdeas.id })
  return row!.id
}

export async function updateFeature(id: number, patch: FeatureUpdateInput): Promise<boolean> {
  const rows = await useDb()
    .update(schema.featureIdeas)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(schema.featureIdeas.id, id))
    .returning({ id: schema.featureIdeas.id })
  return rows.length > 0
}

/** Toggle the user's upvote. Returns whether the card is now upvoted, or null if it does not exist. */
export async function toggleVote(userId: string, ideaId: number): Promise<boolean | null> {
  const db = useDb()
  const V = schema.featureVotes
  const exists = await db.select({ id: schema.featureIdeas.id }).from(schema.featureIdeas).where(eq(schema.featureIdeas.id, ideaId))
  if (!exists.length) return null
  const removed = await db
    .delete(V)
    .where(and(eq(V.ideaId, ideaId), eq(V.userId, userId)))
    .returning({ ideaId: V.ideaId })
  if (!removed.length) await db.insert(V).values({ ideaId, userId }).onConflictDoNothing()
  await touch(ideaId)
  return !removed.length
}

export async function addComment(userId: string, ideaId: number, input: FeatureCommentInput): Promise<boolean> {
  const db = useDb()
  const exists = await db.select({ id: schema.featureIdeas.id }).from(schema.featureIdeas).where(eq(schema.featureIdeas.id, ideaId))
  if (!exists.length) return false
  await db.insert(schema.featureComments).values({ ideaId, userId, kind: input.kind, body: input.body })
  await touch(ideaId)
  return true
}

/** Delete a comment: its author, or any admin. */
export async function deleteComment(userId: string, isAdmin: boolean, ideaId: number, commentId: number): Promise<boolean> {
  const C = schema.featureComments
  const rows = await useDb()
    .delete(C)
    .where(and(eq(C.id, commentId), eq(C.ideaId, ideaId), isAdmin ? undefined : eq(C.userId, userId)))
    .returning({ id: C.id })
  return rows.length > 0
}
