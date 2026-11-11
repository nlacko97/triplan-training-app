import { and, desc, eq, gte, inArray, lt, lte, or, sql, type SQL } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { liveWorkouts } from '../../utils/workouts'
import { getPeople, shareFromOwner, type FriendshipRow } from './friendships'
import { reactionsFor, summarizeReactions } from './reactions'
import { pairsForWorkouts } from '../pairing/read'
import {
  projectActivity,
  type ApiFeed,
  type ApiFeedItem,
  type ApiPulse,
  type ApiTogether,
  type FeedSport,
  type FriendPerson,
  type ShareLevel,
  type SharedActivityFields,
} from '~~/shared/friends'
import { addDaysIso, buildPulse, HIGHLIGHT_LOOKBACK_DAYS, highlightsFor, weekStartIso, type PulseRow } from '~~/shared/friendsHighlights'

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
 * `visibleHistory` (highlights, Squad pulse) goes through the same owners and
 * the same projection, so derived facts only ever use shared fields.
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


function sportCond(sport: FeedSport | null | undefined): SQL | null {
  if (!sport) return null
  const col = sql`${schema.intervalsIcuWorkouts.payload}->>'sport'`
  if (sport === 'other') return sql`coalesce(${col}, 'other') not in ('swim', 'bike', 'run')`
  return sql`${col} = ${sport}`
}

export async function visibleFriendActivities(
  viewerId: string,
  opts: { before?: string | null; limit?: number; sport?: FeedSport | null; ownerId?: string | null } = {},
): Promise<ApiFeed> {
  const db = useDb()
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), PAGE_MAX)
  const owners = await visibleOwners(viewerId)
  const cursor = parseCursor(opts.before)

  // A person filter can only narrow to someone the viewer may already see.
  const ownerIds = opts.ownerId ? (owners.has(opts.ownerId) ? [opts.ownerId] : []) : [...owners.keys()]
  if (!ownerIds.length) return { items: [], people: {}, nextBefore: null }

  const w = schema.intervalsIcuWorkouts
  const conds = [liveWorkouts(), inArray(w.userId, ownerIds), sql`${w.workoutDate} is not null`]
  if (cursor) {
    conds.push(or(lt(w.workoutDate, cursor.date), and(eq(w.workoutDate, cursor.date), lt(w.id, cursor.id)))!)
  }
  const sc = sportCond(opts.sport)
  if (sc) conds.push(sc)
  const rows = await db
    .select({
      id: w.id,
      userId: w.userId,
      externalId: w.externalId,
      workoutDate: w.workoutDate,
      payload: w.payload,
      gps: sql<boolean>`(${w.source} = 'garmin' and coalesce(${w.payload}->>'sport', '') in ('run', 'bike', 'ski', 'other')) or coalesce(jsonb_exists(${w.raw}->'stream_types', 'latlng'), false)`,
    })
    .from(w)
    .where(and(...conds))
    .orderBy(desc(w.workoutDate), desc(w.id))
    .limit(limit + 1)

  const page = rows.slice(0, limit)
  const pageOwners = [...new Set(page.map((r) => r.userId))]
  const people = await getPeople(pageOwners)
  const ids = page.map((r) => r.id)

  const reactions = summarizeReactions(await reactionsFor(ids), viewerId, (id) => owners.has(id))

  // Highlights compare each activity with the owner's own shared history.
  const dates = page.map((r) => r.workoutDate!).sort()
  const history = dates.length
    ? await visibleHistory(viewerId, owners, {
        from: addDaysIso(dates[0]!, -HIGHLIGHT_LOOKBACK_DAYS),
        to: dates.at(-1)!,
        ownerIds: pageOwners,
      })
    : []
  const historyBy = new Map<string, PulseRow[]>()
  for (const h of history) historyBy.set(h.ownerId, [...(historyBy.get(h.ownerId) ?? []), h])

  // Done together: GPS-detected pairs first, planned shared sessions as the fallback.
  const planned = await togetherFor(
    viewerId,
    page.map((r) => ({ ownerId: r.userId, date: r.workoutDate!, sport: String((r.payload as { sport?: unknown }).sport ?? '') })),
  )
  const detected = await detectedTogether(viewerId, ids, owners)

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
      // Route art is owner-only (services/friends/route.ts): never true on a friend's row.
      hasRoute: r.userId === viewerId && !!r.gps,
      reactions: reactions.get(r.id) ?? { total: 0, byKind: {}, mine: null, fromIds: [] },
      highlights: highlightsFor({ ...fields, id: r.id }, historyBy.get(r.userId) ?? []),
      together: detected.get(r.id) ?? planned.get(`${r.userId}|${r.workoutDate}|${fields.sport}`) ?? null,
    })
    shown.set(r.userId, owner)
  }
  const extra = new Set<string>()
  for (const it of items) {
    for (const id of [...(it.together?.partnerIds ?? []), ...it.reactions.fromIds]) if (!shown.has(id)) extra.add(id)
  }
  if (extra.size) for (const [id, p] of await getPeople([...extra])) shown.set(id, p)
  const last = rows.length > limit ? page[page.length - 1] : null
  return { items, people: Object.fromEntries(shown), nextBefore: last ? `${last.workoutDate}|${last.id}` : null }
}

const HISTORY_MAX = 3000

/**
 * The visible owners' activities in a date range, projected field by field
 * (same allow-list as the feed). Feeds highlights and the Squad pulse.
 */
export async function visibleHistory(
  viewerId: string,
  owners: Map<string, ShareLevel>,
  range: { from: string; to: string; ownerIds?: string[] },
): Promise<PulseRow[]> {
  const ownerIds = (range.ownerIds ?? [...owners.keys()]).filter((id) => owners.has(id))
  if (!ownerIds.length) return []
  const w = schema.intervalsIcuWorkouts
  const rows = await useDb()
    .select({ id: w.id, userId: w.userId, workoutDate: w.workoutDate, payload: w.payload })
    .from(w)
    .where(and(liveWorkouts(), inArray(w.userId, ownerIds), gte(w.workoutDate, range.from), lte(w.workoutDate, range.to)))
    .orderBy(desc(w.workoutDate), desc(w.id))
    .limit(HISTORY_MAX)
  const out: PulseRow[] = []
  for (const r of rows) {
    const f = projectActivity({ ...r.payload, date: r.workoutDate }, owners.get(r.userId) ?? 'none')
    if (!f) continue
    out.push({
      id: r.id,
      ownerId: r.userId,
      sport: f.sport,
      date: f.date,
      timeOfDay: f.timeOfDay,
      movingTimeSec: f.movingTimeSec,
      distanceM: f.distanceM,
      elevationGainM: f.elevationGainM,
      avgSpeedMps: f.avgSpeedMps,
    })
  }
  return out
}

/** Everyone's week so far, for the top of the timeline. */
export async function squadPulse(viewerId: string, today: string): Promise<ApiPulse> {
  const owners = await visibleOwners(viewerId)
  const rows = await visibleHistory(viewerId, owners, { from: weekStartIso(today), to: today })
  const pulse = buildPulse(rows, [...owners.keys()], viewerId, today)
  const info = Object.fromEntries(await getPeople([...owners.keys()]))
  return { ...pulse, today, info, people: pulse.people.filter((p) => info[p.id]), beats: pulse.beats.filter((b) => info[b.ownerId]) }
}


/**
 * Activities that were really done together, detected from GPS (or confirmed
 * by the athlete) in server/services/pairing. Only `together` pairs; a partner
 * is named only if the viewer may already see them (themselves or a friend
 * who shares with them), exactly like planned shared sessions. Two rows of one
 * partner's session (watch + re-upload) collapse to one partner.
 */
async function detectedTogether(
  viewerId: string,
  workoutIds: number[],
  visible: Map<string, ShareLevel>,
): Promise<Map<number, ApiTogether>> {
  const out = new Map<number, ApiTogether>()
  const pairs = await pairsForWorkouts(viewerId, workoutIds)
  if (!pairs.size) return out
  const people = await getPeople([...new Set([...pairs.values()].flatMap((l) => l.map((e) => e.partnerUserId)))])
  for (const [workoutId, entries] of pairs) {
    const byPartner = new Map<string, number>()
    const partnerWorkouts: number[] = []
    for (const e of entries) {
      if (e.status !== 'together') continue
      if (!(e.partnerUserId === viewerId || visible.has(e.partnerUserId)) || !people.has(e.partnerUserId)) continue
      byPartner.set(e.partnerUserId, Math.max(byPartner.get(e.partnerUserId) ?? 0, e.togetherSec))
      partnerWorkouts.push(e.partnerWorkoutId)
    }
    if (!byPartner.size) continue
    out.set(workoutId, {
      source: 'detected',
      sharedSessionId: null,
      partnerIds: [...byPartner.keys()],
      partnerWorkoutIds: partnerWorkouts,
      togetherSec: Math.max(...byPartner.values()),
    })
  }
  return out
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
): Promise<Map<string, ApiTogether>> {
  const out = new Map<string, ApiTogether>()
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
    if (partnerIds.length) {
      out.set(`${a.ownerId}|${a.date}|${a.sport}`, { source: 'planned', sharedSessionId: s.id, partnerIds, partnerWorkoutIds: [], togetherSec: null })
    }
  }
  return out
}

/**
 * One friend's (or my own) activity as the viewer may see it: the owner's
 * share level run through `projectActivity`, nothing else. Null when the
 * activity isn't live, isn't the viewer's or an accepted friend's, or the
 * owner shares `none`. Never returns the payload, externalId or a link.
 */
export async function visibleFriendActivity(viewerId: string, workoutId: number): Promise<SharedActivityFields | null> {
  const w = schema.intervalsIcuWorkouts
  const [row] = await useDb()
    .select({ userId: w.userId, workoutDate: w.workoutDate, payload: w.payload })
    .from(w)
    .where(and(liveWorkouts(), eq(w.id, workoutId)))
    .limit(1)
  if (!row) return null
  const level = (await visibleOwners(viewerId)).get(row.userId)
  if (!level) return null
  return projectActivity({ ...row.payload, date: row.workoutDate }, level)
}
