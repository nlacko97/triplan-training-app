import { and, eq, ilike, isNotNull, ne, or, inArray, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import type { ApiPersonSearchResult, PersonRelation } from '~~/shared/friends'

/**
 * Find people to befriend. There is deliberately no "list everyone": a search
 * needs at least MIN_QUERY characters and returns at most MAX_RESULTS people.
 *
 * - Text without "@" matches the start of any word of the display name
 *   ("las" → "Laszlo Nagy", "nag" → "Laszlo Nagy").
 * - Text with "@" matches an email address exactly (case-insensitive), so an
 *   address can't be guessed letter by letter. The email is never returned.
 * - Only users who finished onboarding are findable, never the viewer.
 * - Results carry name + avatar + how they relate to the viewer. Nothing else.
 */

export const MIN_QUERY = 3
export const MAX_QUERY = 60
export const MAX_RESULTS = 8

export type SearchQuery = { kind: 'email'; email: string } | { kind: 'name'; prefix: string } | null

/** Validate and classify a raw query. Null = too short / unusable. */
export function parseSearchQuery(raw: string): SearchQuery {
  const q = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_QUERY)
  if (q.length < MIN_QUERY) return null
  if (q.includes('@')) {
    const email = q.toLowerCase()
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { kind: 'email', email } : null
  }
  return { kind: 'name', prefix: q }
}

/** Escape LIKE wildcards so "%" or "_" in a query match literally. */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`)
}

export async function searchPeople(viewerId: string, raw: string): Promise<ApiPersonSearchResult[]> {
  const query = parseSearchQuery(raw)
  if (!query) return []
  const db = useDb()
  const u = schema.user

  const match =
    query.kind === 'email'
      ? sql`lower(${u.email}) = ${query.email}`
      : or(ilike(u.name, `${escapeLike(query.prefix)}%`), ilike(u.name, `% ${escapeLike(query.prefix)}%`))

  const rows = await db
    .select({ id: u.id, name: u.name, image: u.image })
    .from(u)
    .where(and(match, ne(u.id, viewerId), isNotNull(u.onboardingCompletedAt)))
    .orderBy(u.name)
    .limit(MAX_RESULTS)
  if (!rows.length) return []

  const ids = rows.map((r) => r.id)
  const f = schema.friendships
  const links = await db
    .select()
    .from(f)
    .where(
      or(
        and(eq(f.userA, viewerId), inArray(f.userB, ids)),
        and(eq(f.userB, viewerId), inArray(f.userA, ids)),
      ),
    )
  const byOther = new Map(links.map((l) => [l.userA === viewerId ? l.userB : l.userA, l]))

  return rows.map((r) => {
    const link = byOther.get(r.id)
    let relation: PersonRelation = 'none'
    if (link?.status === 'accepted') relation = 'friends'
    else if (link) relation = link.requestedBy === viewerId ? 'outgoing' : 'incoming'
    return { id: r.id, name: r.name, image: r.image ?? null, relation, friendshipId: link?.id ?? null }
  })
}
