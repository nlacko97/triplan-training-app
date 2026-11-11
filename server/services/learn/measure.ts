import { sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { loadLearnLibrary } from './library'
import { GLOSSARY } from '../../../shared/learn/glossary'
import type { LearnEventKind } from '../../../shared/learn/schema'

/**
 * Learn measurement writes (plan §8). Signed-in readers only; refs are checked
 * against the published library and the glossary so the tables only ever hold
 * real slugs and keys.
 */

async function publishedSlugs(): Promise<Set<string>> {
  const lib = await loadLearnLibrary()
  return new Set(lib.articles.map((a) => a.article.frontMatter).filter((fm) => fm?.status === 'published').map((fm) => fm!.slug))
}

export async function isKnownRef(kind: LearnEventKind | 'feedback', ref: string): Promise<boolean> {
  if (kind === 'term_open') return Object.hasOwn(GLOSSARY, ref)
  return (await publishedSlugs()).has(ref)
}

/** Latest answer wins; `useful: null` clears it. */
export async function saveFeedback(userId: string, slug: string, useful: boolean | null): Promise<void> {
  const db = useDb()
  if (useful === null) {
    await db.execute(sql`delete from learn_feedback where user_id = ${userId} and slug = ${slug}`)
    return
  }
  await db
    .insert(schema.learnFeedback)
    .values({ userId, slug, useful, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [schema.learnFeedback.userId, schema.learnFeedback.slug], set: { useful, updatedAt: new Date() } })
}

/** At most one row per athlete, kind, ref and athlete-local day. */
export async function recordEvent(userId: string, kind: LearnEventKind, ref: string): Promise<void> {
  const day = await loadAthleteToday(userId)
  await useDb().insert(schema.learnEvents).values({ userId, kind, ref, day }).onConflictDoNothing()
}

/**
 * One reader's own progress: articles they've opened (any day) and their
 * "Was this useful?" answers. Read state used to live in one browser-wide
 * localStorage key, so everyone on a shared browser saw each other's ticks;
 * for signed-in readers the server is now the source of truth.
 */
export async function loadLearnProgress(userId: string): Promise<{ read: string[]; useful: Record<string, boolean> }> {
  const db = useDb()
  const reads = await db.execute<{ ref: string }>(sql`select distinct ref from learn_events where user_id = ${userId} and kind = 'article_view'`)
  const answers = await db.execute<{ slug: string; useful: boolean }>(sql`select slug, useful from learn_feedback where user_id = ${userId}`)
  return {
    read: reads.rows.map((r) => r.ref),
    useful: Object.fromEntries(answers.rows.map((r) => [r.slug, r.useful])),
  }
}
