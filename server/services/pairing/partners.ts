import { and, eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { getPeople, pairingFriendIds } from '../friends/friendships'
import { visibleFriendActivity } from '../friends/feed'
import { pairsForWorkouts } from './read'
import type { ApiActivityPartner, ApiActivityPartners } from '~~/shared/friends'

/**
 * The "Together with…" row on MY activity page, and the confirm / dismiss
 * actions. PRIVACY: the partner's side comes only from `visibleFriendActivity`
 * (the owner's share level through `projectActivity`); no externalId, no link,
 * no coordinates. A pair is hidden as soon as sharing is off on either side.
 */

export async function activityPartners(viewerId: string, externalId: string): Promise<ApiActivityPartners> {
  const W = schema.intervalsIcuWorkouts
  const [mine] = await useDb()
    .select({ id: W.id })
    .from(W)
    .where(and(userLiveWorkouts(viewerId), eq(W.externalId, externalId)))
    .limit(1)
  if (!mine) throw createError({ statusCode: 404, statusMessage: 'Activity not found' })

  const entries = (await pairsForWorkouts(viewerId, [mine.id])).get(mine.id) ?? []
  // One row per person: duplicate uploads of one session (watch + re-upload) collapse.
  const best = new Map<string, (typeof entries)[number]>()
  for (const e of entries) {
    const cur = best.get(e.partnerUserId)
    if (!cur || e.togetherSec > cur.togetherSec) best.set(e.partnerUserId, e)
  }
  const people = await getPeople([...best.keys()])
  const partners: ApiActivityPartner[] = []
  for (const e of best.values()) {
    const person = people.get(e.partnerUserId)
    if (!person) continue
    partners.push({
      pairId: e.pairId,
      status: e.status,
      method: e.method,
      togetherSec: e.togetherSec,
      person,
      activity: await visibleFriendActivity(viewerId, e.partnerWorkoutId),
    })
  }
  partners.sort((a, b) => a.person.name.localeCompare(b.person.name))
  return { partners }
}

async function myPair(viewerId: string, pairId: number) {
  const P = schema.activityPairs
  const [row] = await useDb().select().from(P).where(eq(P.id, pairId)).limit(1)
  if (!row || (row.userA !== viewerId && row.userB !== viewerId)) {
    throw createError({ statusCode: 404, statusMessage: 'Pair not found' })
  }
  const other = row.userA === viewerId ? row.userB : row.userA
  if (!(await pairingFriendIds(viewerId)).includes(other)) {
    throw createError({ statusCode: 404, statusMessage: 'Pair not found' })
  }
  return row
}

/** "Yes, we swam together": `suggested` → `together`. Idempotent. */
export async function confirmPair(viewerId: string, pairId: number): Promise<void> {
  const row = await myPair(viewerId, pairId)
  if (row.status === 'together' && row.confirmedBy) return
  if (row.status !== 'suggested') throw createError({ statusCode: 409, statusMessage: 'Nothing to confirm' })
  const P = schema.activityPairs
  await useDb()
    .update(P)
    .set({ status: 'together', confirmedBy: viewerId, updatedAt: new Date() })
    .where(and(eq(P.id, pairId), eq(P.status, 'suggested')))
}

/** "Not together": `together` or `suggested` → `dismissed`; the detector never overwrites it. Idempotent. */
export async function dismissPair(viewerId: string, pairId: number): Promise<void> {
  const row = await myPair(viewerId, pairId)
  if (row.status === 'dismissed') return
  if (row.status !== 'together' && row.status !== 'suggested') {
    throw createError({ statusCode: 409, statusMessage: 'Nothing to dismiss' })
  }
  const P = schema.activityPairs
  await useDb()
    .update(P)
    .set({ status: 'dismissed', dismissedBy: viewerId, updatedAt: new Date() })
    .where(eq(P.id, pairId))
}
