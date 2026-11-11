import { and, eq, inArray, or } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { liveWorkouts } from '../../utils/workouts'
import { pairingPartners } from '../friends/friendships'

/**
 * Read detected pairs. PRIVACY: every read re-checks the friendship (accepted,
 * both sides share at least `sessions`), so removing a friend or setting
 * `none` hides pairs immediately; the rows are kept. Only `together` pairs
 * are visible to anyone; `suggested` ones only to the owner of that side.
 * Dismissed and apart pairs are never returned. No coordinates exist here.
 */

export type PairEntry = {
  pairId: number
  partnerUserId: string
  partnerWorkoutId: number
  status: 'together' | 'suggested'
  method: 'gps' | 'time'
  togetherSec: number
}

export async function pairsForWorkouts(viewerId: string, workoutIds: number[]): Promise<Map<number, PairEntry[]>> {
  const out = new Map<number, PairEntry[]>()
  if (!workoutIds.length) return out
  const db = useDb()
  const P = schema.activityPairs
  const pairs = await db
    .select()
    .from(P)
    .where(
      and(
        inArray(P.status, ['together', 'suggested']),
        or(inArray(P.workoutA, workoutIds), inArray(P.workoutB, workoutIds)),
      ),
    )
  if (!pairs.length) return out

  // Friendship still passes the pairing rule for the two athletes of the pair.
  const users = [...new Set(pairs.flatMap((p) => [p.userA, p.userB]))]
  const F = schema.friendships
  const friendRows = await db
    .select()
    .from(F)
    .where(and(eq(F.status, 'accepted'), inArray(F.userA, users), inArray(F.userB, users)))
  const eligible = new Set<string>()
  for (const f of friendRows) {
    if (pairingPartners(f.userA, [f]).length) eligible.add(`${f.userA}|${f.userB}`)
  }

  // The partner workout must be live.
  const W = schema.intervalsIcuWorkouts
  const wanted = new Set(workoutIds)
  const partnerIds = pairs.flatMap((p) => [p.workoutA, p.workoutB]).filter((id) => !wanted.has(id))
  const live = new Set(
    partnerIds.length
      ? (await db.select({ id: W.id }).from(W).where(and(liveWorkouts(), inArray(W.id, partnerIds)))).map((r) => r.id)
      : [],
  )

  for (const p of pairs) {
    const key = p.userA < p.userB ? `${p.userA}|${p.userB}` : `${p.userB}|${p.userA}`
    if (!eligible.has(key)) continue
    const sides = [
      { mine: p.workoutA, owner: p.userA, other: p.workoutB, otherUser: p.userB },
      { mine: p.workoutB, owner: p.userB, other: p.workoutA, otherUser: p.userA },
    ]
    for (const s of sides) {
      if (!wanted.has(s.mine)) continue
      if (!wanted.has(s.other) && !live.has(s.other)) continue
      if (p.status === 'suggested' && s.owner !== viewerId) continue
      const list = out.get(s.mine) ?? []
      list.push({
        pairId: p.id,
        partnerUserId: s.otherUser,
        partnerWorkoutId: s.other,
        status: p.status as 'together' | 'suggested',
        method: p.method,
        togetherSec: p.togetherSec,
      })
      out.set(s.mine, list)
    }
  }
  return out
}
