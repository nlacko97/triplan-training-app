import { and, desc, eq, inArray, lt, or, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { liveWorkouts } from '../../utils/workouts'
import { getPeople, shareFromOwner, type FriendshipRow } from './friendships'
import { projectActivity, type ApiFeed, type ApiFeedItem, type FriendPerson, type ShareLevel } from '~~/shared/friends'

/**
 * The friends timeline, and the ONLY way friend-facing code reads another
 * athlete's activities.
 *
 * PRIVACY: `visibleFriendActivities(viewerId, …)` applies the share level of
 * the OWNER towards the VIEWER (the owner's side of the friendship row) and
 * hands every row to `projectActivity` (shared/friends.ts), an allow-list that
 * never exposes HR, RPE, notes, wellness, maps or the plan. Friends with level
 * `none` and pending / removed friendships contribute no rows at all. The
 * viewer's own activities are included at full `sessions_load`.
 * Tests: tests/unit/friends.test.ts, scripts: server/scripts/friends-smoke.ts.
 */

const PAGE_MAX = 50

type Cursor = { date: string; id: number }

export function parseCursor(raw: string | null | undefined): Cursor | null {
  const m = typeof raw === 'string' ? /^(\d{4}-\d{2}-\d{2})\|(\d+)$/.exec(raw) : null
  return m ? { date: m[1]!, id: Number(m[2]) } : null
}

type FriendshipLike = Pick<FriendshipRow, 'userA' | 'userB' | 'status' | 'aShares' | 'bShares'>

/**
 * Pure: whose activities `viewerId` may read, and at what level. Each friend
 * contributes the level THEY grant the viewer; `none`, pending and unrelated
 * rows contribute nothing. The viewer sees their own at full detail.
 */
export function ownerLevels(viewerId: string, rows: FriendshipLike[]): Map<string, ShareLevel> {
  const owners = new Map<string, ShareLevel>([[viewerId, 'sessions_load']])
  for (const f of rows) {
    if (f.status !== 'accepted' || (f.userA !== viewerId && f.userB !== viewerId)) continue
    const ownerId = f.userA === viewerId ? f.userB : f.userA
    const level = shareFromOwner(f, ownerId)
    if (level !== 'none') owners.set(ownerId, level)
  }
  return owners
}

export async function visibleOwners(viewerId: string): Promise<Map<string, ShareLevel>> {
  const rows = await useDb().query.friendships.findMany({
    where: and(
      eq(schema.friendships.status, 'accepted'),
      or(eq(schema.friendships.userA, viewerId), eq(schema.friendships.userB, viewerId)),
    ),
  })
  return ownerLevels(viewerId, rows)
}

export async function visibleFriendActivities(
  viewerId: string,
  opts: { before?: string | null; limit?: number } = {},
): Promise<ApiFeed> {
  const db = useDb()
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), PAGE_MAX)
  const owners = await visibleOwners(viewerId)
  const cursor = parseCursor(opts.before)

  const w = schema.intervalsIcuWorkouts
  const conds = [liveWorkouts(), inArray(w.userId, [...owners.keys()]), sql`${w.workoutDate} is not null`]
  if (cursor) {
    conds.push(or(lt(w.workoutDate, cursor.date), and(eq(w.workoutDate, cursor.date), lt(w.id, cursor.id)))!)
  }
  const rows = await db
    .select({ id: w.id, userId: w.userId, externalId: w.externalId, workoutDate: w.workoutDate, payload: w.payload })
    .from(w)
    .where(and(...conds))
    .orderBy(desc(w.workoutDate), desc(w.id))
    .limit(limit + 1)

  const page = rows.slice(0, limit)
  const people = await getPeople([...new Set(page.map((r) => r.userId))])
  const ids = page.map((r) => r.id)

  const kudos = ids.length
    ? await db
        .select({ workoutId: schema.activityKudos.workoutId, userId: schema.activityKudos.userId })
        .from(schema.activityKudos)
        .where(inArray(schema.activityKudos.workoutId, ids))
    : []
  const kudosCount = new Map<number, number>()
  const kudosMine = new Set<number>()
  for (const k of kudos) {
    kudosCount.set(k.workoutId, (kudosCount.get(k.workoutId) ?? 0) + 1)
    if (k.userId === viewerId) kudosMine.add(k.workoutId)
  }

  const together = await togetherFor(
    viewerId,
    page.map((r) => ({ ownerId: r.userId, date: r.workoutDate!, sport: String((r.payload as { sport?: unknown }).sport ?? '') })),
  )

  const items: ApiFeedItem[] = []
  const shown = new Map<string, FriendPerson>()
  for (const r of page) {
    const fields = projectActivity({ ...r.payload, date: r.workoutDate }, owners.get(r.userId) ?? 'none')
    const owner = people.get(r.userId)
    if (!fields || !owner) continue
    items.push({
      ...fields,
      workoutId: r.id,
      ownerId: r.userId,
      mine: r.userId === viewerId,
      externalId: r.userId === viewerId ? r.externalId : null,
      kudosCount: kudosCount.get(r.id) ?? 0,
      kudosByMe: kudosMine.has(r.id),
      together: together.get(`${r.userId}|${r.workoutDate}|${fields.sport}`) ?? null,
    })
    shown.set(r.userId, owner)
  }
  for (const it of items) {
    for (const id of it.together?.partnerIds ?? []) {
      const p = people.get(id) ?? (await getPeople([id])).get(id)
      if (p) shown.set(id, p)
    }
  }
  const last = rows.length > limit ? page[page.length - 1] : null
  return { items, people: Object.fromEntries(shown), nextBefore: last ? `${last.workoutDate}|${last.id}` : null }
}

/**
 * Activities that were a shared session: the owner accepted an active shared
 * session of the same sport on that date. Partners shown are limited to people
 * the viewer may already see (themselves and their accepted friends), so a
 * shared session never reveals a stranger's name.
 */
async function togetherFor(
  viewerId: string,
  acts: Array<{ ownerId: string; date: string; sport: string }>,
): Promise<Map<string, { sharedSessionId: number; partnerIds: string[] }>> {
  const out = new Map<string, { sharedSessionId: number; partnerIds: string[] }>()
  const run = acts.filter((a) => a.sport === 'run' || a.sport === 'bike' || a.sport === 'swim')
  if (!run.length) return out
  const db = useDb()
  const dates = [...new Set(run.map((a) => a.date))]
  const owners = [...new Set(run.map((a) => a.ownerId))]
  const sessions = await db
    .select({ id: schema.sharedSessions.id, date: schema.sharedSessions.date, sport: schema.sharedSessions.sport })
    .from(schema.sharedSessions)
    .innerJoin(
      schema.sharedSessionParticipants,
      eq(schema.sharedSessionParticipants.sharedSessionId, schema.sharedSessions.id),
    )
    .where(
      and(
        eq(schema.sharedSessions.status, 'active'),
        inArray(schema.sharedSessions.date, dates),
        inArray(schema.sharedSessionParticipants.userId, owners),
        eq(schema.sharedSessionParticipants.status, 'accepted'),
      ),
    )
  if (!sessions.length) return out
  const parts = await db
    .select({
      sharedSessionId: schema.sharedSessionParticipants.sharedSessionId,
      userId: schema.sharedSessionParticipants.userId,
    })
    .from(schema.sharedSessionParticipants)
    .where(
      and(
        inArray(schema.sharedSessionParticipants.sharedSessionId, sessions.map((s) => s.id)),
        eq(schema.sharedSessionParticipants.status, 'accepted'),
      ),
    )
  const visible = await visibleOwners(viewerId)
  const people = await getPeople([...new Set(parts.map((p) => p.userId))])
  for (const a of run) {
    const s = sessions.find((x) => x.date === a.date && x.sport === a.sport)
    if (!s) continue
    const members = parts.filter((p) => p.sharedSessionId === s.id).map((p) => p.userId)
    if (!members.includes(a.ownerId)) continue
    const partnerIds = members.filter((id) => id !== a.ownerId && (id === viewerId || visible.has(id)) && people.has(id))
    if (partnerIds.length) out.set(`${a.ownerId}|${a.date}|${a.sport}`, { sharedSessionId: s.id, partnerIds })
  }
  return out
}
