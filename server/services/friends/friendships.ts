import { and, eq, inArray, or } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { notify } from '../notifications/send'
import { afterFriendshipPairing } from '../pairing/hooks'
import type { ApiFriend, ApiFriendRequest, ApiFriendsList, FriendPerson, ShareLevel } from '~~/shared/friends'

/**
 * Friendships (Friends v1). One row per pair with `user_a < user_b`; each side
 * has its own share level (`a_shares` = what A lets B see). Declining,
 * cancelling and unfriending all delete the row.
 *
 * PRIVACY: this file never reads activities. What a friend may see is decided
 * only in feed.ts (`visibleFriendActivities`) from the levels stored here.
 */

export type FriendshipRow = typeof schema.friendships.$inferSelect

/** Canonical (sorted) pair, so a pair can't exist twice. */
export function pairOf(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a]
}

/** What `ownerId` lets the other person of this friendship see. */
export function shareFromOwner(f: Pick<FriendshipRow, 'userA' | 'aShares' | 'bShares'>, ownerId: string): ShareLevel {
  return f.userA === ownerId ? f.aShares : f.bShares
}

function otherOf(f: Pick<FriendshipRow, 'userA' | 'userB'>, me: string): string {
  return f.userA === me ? f.userB : f.userA
}

export async function findFriendship(a: string, b: string): Promise<FriendshipRow | undefined> {
  const [userA, userB] = pairOf(a, b)
  return useDb().query.friendships.findFirst({
    where: and(eq(schema.friendships.userA, userA), eq(schema.friendships.userB, userB)),
  })
}

export async function areFriends(a: string, b: string): Promise<boolean> {
  if (a === b) return false
  return (await findFriendship(a, b))?.status === 'accepted'
}

export async function getPeople(ids: string[]): Promise<Map<string, FriendPerson>> {
  const out = new Map<string, FriendPerson>()
  if (!ids.length) return out
  const rows = await useDb()
    .select({ id: schema.user.id, name: schema.user.name, image: schema.user.image })
    .from(schema.user)
    .where(inArray(schema.user.id, ids))
  for (const r of rows) out.set(r.id, { id: r.id, name: r.name, image: r.image ?? null })
  return out
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name
}

export async function listFriends(userId: string): Promise<ApiFriendsList> {
  const rows = await useDb().query.friendships.findMany({
    where: or(eq(schema.friendships.userA, userId), eq(schema.friendships.userB, userId)),
  })
  const people = await getPeople(rows.map((r) => otherOf(r, userId)))
  const friends: ApiFriend[] = []
  const incoming: ApiFriendRequest[] = []
  const outgoing: ApiFriendRequest[] = []
  for (const r of rows) {
    const otherId = otherOf(r, userId)
    const p = people.get(otherId)
    if (!p) continue
    if (r.status === 'accepted') {
      friends.push({
        ...p,
        friendshipId: r.id,
        iShare: shareFromOwner(r, userId),
        theyShare: shareFromOwner(r, otherId),
        since: r.acceptedAt?.toISOString() ?? null,
      })
    } else {
      const req: ApiFriendRequest = { ...p, friendshipId: r.id, requestedAt: r.createdAt.toISOString() }
      ;(r.requestedBy === userId ? outgoing : incoming).push(req)
    }
  }
  friends.sort((x, y) => x.name.localeCompare(y.name))
  return { friends, incoming, outgoing }
}

/**
 * Ask `targetId` to be friends. If they already asked me, this accepts. The
 * request e-mail goes out through `notify` (respects their friendEmail pref).
 */
export async function requestFriend(
  requesterId: string,
  targetId: string,
): Promise<{ status: 'pending' | 'accepted'; friendshipId: number }> {
  if (requesterId === targetId) throw createError({ statusCode: 400, statusMessage: "You can't befriend yourself" })
  const existing = await findFriendship(requesterId, targetId)
  if (existing) {
    if (existing.status === 'pending' && existing.requestedBy !== requesterId) {
      await acceptFriend(requesterId, existing.id)
      return { status: 'accepted', friendshipId: existing.id }
    }
    return { status: existing.status, friendshipId: existing.id }
  }
  const [userA, userB] = pairOf(requesterId, targetId)
  const [row] = await useDb()
    .insert(schema.friendships)
    .values({ userA, userB, requestedBy: requesterId, status: 'pending' })
    .onConflictDoNothing()
    .returning({ id: schema.friendships.id })
  if (!row) {
    // Lost a race with the other side: the pair exists now.
    const again = await findFriendship(requesterId, targetId)
    return { status: again?.status ?? 'pending', friendshipId: again?.id ?? 0 }
  }
  const people = await getPeople([requesterId])
  const name = people.get(requesterId)?.name ?? 'Someone'
  await notify({
    userId: targetId,
    kind: 'friend_request',
    dedupeKey: `friend-request:${row.id}`,
    subject: `${name} wants to train together on TriPlan`,
    text: `${name} sent you a friend request on TriPlan. Accept it to see each other's sessions and plan sessions together.`,
    href: '/friends',
  })
  return { status: 'pending', friendshipId: row.id }
}

/** Accept a pending request addressed to `userId`. */
export async function acceptFriend(userId: string, friendshipId: number): Promise<FriendshipRow> {
  const row = await useDb().query.friendships.findFirst({ where: eq(schema.friendships.id, friendshipId) })
  if (!row || (row.userA !== userId && row.userB !== userId)) {
    throw createError({ statusCode: 404, statusMessage: 'Request not found' })
  }
  if (row.status === 'accepted') return row
  if (row.requestedBy === userId) {
    throw createError({ statusCode: 400, statusMessage: 'Only the person asked can accept' })
  }
  const [updated] = await useDb()
    .update(schema.friendships)
    .set({ status: 'accepted', acceptedAt: new Date() })
    .where(eq(schema.friendships.id, friendshipId))
    .returning()
  afterFriendshipPairing(updated!.userA, updated!.userB)
  return updated!
}

/** Make a friendship accepted regardless of who asked (invite redemption: both sides consented). */
export async function ensureAccepted(a: string, b: string): Promise<{ row: FriendshipRow; wasAccepted: boolean }> {
  const existing = await findFriendship(a, b)
  if (existing?.status === 'accepted') return { row: existing, wasAccepted: true }
  if (existing) {
    const [updated] = await useDb()
      .update(schema.friendships)
      .set({ status: 'accepted', acceptedAt: new Date() })
      .where(eq(schema.friendships.id, existing.id))
      .returning()
    return { row: updated!, wasAccepted: false }
  }
  const [userA, userB] = pairOf(a, b)
  const [row] = await useDb()
    .insert(schema.friendships)
    .values({ userA, userB, requestedBy: a, status: 'accepted', acceptedAt: new Date() })
    .onConflictDoNothing()
    .returning()
  if (row) return { row, wasAccepted: false }
  return { row: (await findFriendship(a, b))!, wasAccepted: true }
}

/**
 * Decline, cancel or unfriend: deletes the row. Reactions exchanged between the
 * two are removed with it, so nothing of the friendship lingers.
 */
export async function removeFriend(userId: string, friendshipId: number): Promise<void> {
  const db = useDb()
  const row = await db.query.friendships.findFirst({ where: eq(schema.friendships.id, friendshipId) })
  if (!row || (row.userA !== userId && row.userB !== userId)) {
    throw createError({ statusCode: 404, statusMessage: 'Friendship not found' })
  }
  await db.transaction(async (tx) => {
    const mine = await tx
      .select({ id: schema.intervalsIcuWorkouts.id })
      .from(schema.intervalsIcuWorkouts)
      .where(inArray(schema.intervalsIcuWorkouts.userId, [row.userA, row.userB]))
    // Reactions only ever sit between the two (a giver reacts to a friend's workout).
    if (mine.length) {
      await tx.delete(schema.activityReactions).where(
        and(
          inArray(schema.activityReactions.workoutId, mine.map((m) => m.id)),
          inArray(schema.activityReactions.userId, [row.userA, row.userB]),
        ),
      )
    }
    await tx.delete(schema.friendships).where(eq(schema.friendships.id, friendshipId))
  })
}

/** Set what `userId` lets `friendId` see. Only on an accepted friendship. */
export async function setMyShareLevel(userId: string, friendId: string, level: ShareLevel): Promise<void> {
  const row = await findFriendship(userId, friendId)
  if (!row || row.status !== 'accepted') throw createError({ statusCode: 404, statusMessage: 'Friend not found' })
  const set = row.userA === userId ? { aShares: level } : { bShares: level }
  await useDb().update(schema.friendships).set(set).where(eq(schema.friendships.id, row.id))
  // Sharing was off and is on now: look for sessions the two did together meanwhile.
  if (shareFromOwner(row, userId) === 'none' && level !== 'none') afterFriendshipPairing(userId, friendId)
}

/** Accepted friend ids of `userId`. */
export async function acceptedFriendIds(userId: string): Promise<string[]> {
  const rows = await useDb().query.friendships.findMany({
    where: and(
      eq(schema.friendships.status, 'accepted'),
      or(eq(schema.friendships.userA, userId), eq(schema.friendships.userB, userId)),
    ),
  })
  return rows.map((r) => otherOf(r, userId))
}

type PairingFriendshipLike = Pick<FriendshipRow, 'userA' | 'userB' | 'status' | 'aShares' | 'bShares'>

/**
 * Pure: the friends `userId` may be paired with. PRIVACY: the friendship must
 * be accepted AND both sides must share at least `sessions` with each other.
 * If either side shares `none`, pairing neither runs nor shows anything.
 */
export function pairingPartners(userId: string, rows: PairingFriendshipLike[]): string[] {
  const out: string[] = []
  for (const f of rows) {
    if (f.status !== 'accepted' || (f.userA !== userId && f.userB !== userId)) continue
    if (f.aShares === 'none' || f.bShares === 'none') continue
    out.push(otherOf(f, userId))
  }
  return out
}

export async function pairingFriendIds(userId: string): Promise<string[]> {
  const rows = await useDb().query.friendships.findMany({
    where: and(
      eq(schema.friendships.status, 'accepted'),
      or(eq(schema.friendships.userA, userId), eq(schema.friendships.userB, userId)),
    ),
  })
  return pairingPartners(userId, rows)
}
