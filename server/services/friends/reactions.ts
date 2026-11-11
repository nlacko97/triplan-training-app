import { and, eq, inArray } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { liveWorkouts } from '../../utils/workouts'
import { findFriendship, getPeople, shareFromOwner } from './friendships'
import { levelRank, type ApiReactionGivers, type ApiReactions, type ReactionKind } from '~~/shared/friends'

/**
 * Reactions on the friends timeline. Allowed only on a live workout
 * whose owner is an accepted friend of the giver AND shares at least
 * `sessions` with them: you can't react to what you can't see. No reactions on your
 * own workouts. One per giver per activity; reacting again changes the kind.
 */

async function assertCanReact(giverId: string, workoutId: number): Promise<void> {
  const w = await useDb().query.intervalsIcuWorkouts.findFirst({
    where: and(eq(schema.intervalsIcuWorkouts.id, workoutId), liveWorkouts()),
    columns: { userId: true },
  })
  const notFound = createError({ statusCode: 404, statusMessage: 'Activity not found' })
  if (!w || w.userId === giverId) throw notFound
  const f = await findFriendship(giverId, w.userId)
  // Same 404 for "not a friend" and "shares nothing", so ids can't be probed.
  if (!f || f.status !== 'accepted' || levelRank(shareFromOwner(f, w.userId)) < levelRank('sessions')) throw notFound
}

export async function giveReaction(giverId: string, workoutId: number, kind: ReactionKind = 'nod'): Promise<void> {
  await assertCanReact(giverId, workoutId)
  await useDb()
    .insert(schema.activityReactions)
    .values({ workoutId, userId: giverId, kind })
    .onConflictDoUpdate({ target: [schema.activityReactions.workoutId, schema.activityReactions.userId], set: { kind } })
}

export async function removeReaction(giverId: string, workoutId: number): Promise<void> {
  await useDb()
    .delete(schema.activityReactions)
    .where(and(eq(schema.activityReactions.workoutId, workoutId), eq(schema.activityReactions.userId, giverId)))
}

type ReactionRow = { workoutId: number; userId: string; kind: string; createdAt: Date }

/**
 * Pure: per-workout reaction summaries. `canSee` limits the avatars to people the
 * viewer may already see, so a reaction never reveals a stranger.
 */
export function summarizeReactions(rows: ReactionRow[], viewerId: string, canSee: (id: string) => boolean): Map<number, ApiReactions> {
  const out = new Map<number, ApiReactions>()
  const sorted = [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
  for (const r of sorted) {
    const n = out.get(r.workoutId) ?? { total: 0, byKind: {}, mine: null, fromIds: [] }
    const kind = r.kind as ReactionKind
    n.total++
    n.byKind[kind] = (n.byKind[kind] ?? 0) + 1
    if (r.userId === viewerId) n.mine = kind
    if ((r.userId === viewerId || canSee(r.userId)) && n.fromIds.length < 4) n.fromIds.push(r.userId)
    out.set(r.workoutId, n)
  }
  return out
}

export async function reactionsFor(workoutIds: number[]): Promise<ReactionRow[]> {
  if (!workoutIds.length) return []
  return useDb()
    .select({
      workoutId: schema.activityReactions.workoutId,
      userId: schema.activityReactions.userId,
      kind: schema.activityReactions.kind,
      createdAt: schema.activityReactions.createdAt,
    })
    .from(schema.activityReactions)
    .where(inArray(schema.activityReactions.workoutId, workoutIds))
}

/** Who reacted to my own activity (by its intervals external id). */
export async function reactionsOnMyActivity(ownerId: string, externalId: string): Promise<ApiReactionGivers> {
  const w = await useDb().query.intervalsIcuWorkouts.findFirst({
    where: and(
      eq(schema.intervalsIcuWorkouts.userId, ownerId),
      eq(schema.intervalsIcuWorkouts.externalId, externalId),
      liveWorkouts(),
    ),
    columns: { id: true },
  })
  if (!w) return { total: 0, byKind: {}, names: [] }
  const rows = await useDb()
    .select({ userId: schema.activityReactions.userId, kind: schema.activityReactions.kind })
    .from(schema.activityReactions)
    .where(eq(schema.activityReactions.workoutId, w.id))
    .orderBy(schema.activityReactions.createdAt)
  const people = await getPeople(rows.map((r) => r.userId))
  const byKind: ApiReactionGivers['byKind'] = {}
  for (const r of rows) byKind[r.kind as ReactionKind] = (byKind[r.kind as ReactionKind] ?? 0) + 1
  return {
    total: rows.length,
    byKind,
    names: rows.map((r) => people.get(r.userId)?.name.trim().split(/\s+/)[0]).filter((n): n is string => !!n),
  }
}
