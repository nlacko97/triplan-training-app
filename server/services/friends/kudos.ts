import { and, eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { liveWorkouts } from '../../utils/workouts'
import { findFriendship, getPeople, shareFromOwner } from './friendships'
import { levelRank, type ApiKudosGivers } from '~~/shared/friends'

/**
 * Kudos. Allowed only on a live workout whose owner is an accepted friend of
 * the giver AND shares at least `sessions` with them: you can't cheer for what
 * you can't see. Kudos on your own workouts don't exist.
 */

async function assertCanKudos(giverId: string, workoutId: number): Promise<void> {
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

export async function giveKudos(giverId: string, workoutId: number): Promise<void> {
  await assertCanKudos(giverId, workoutId)
  await useDb().insert(schema.activityKudos).values({ workoutId, userId: giverId }).onConflictDoNothing()
}

export async function removeKudos(giverId: string, workoutId: number): Promise<void> {
  await useDb()
    .delete(schema.activityKudos)
    .where(and(eq(schema.activityKudos.workoutId, workoutId), eq(schema.activityKudos.userId, giverId)))
}

/** Who cheered my own activity (by its intervals external id). */
export async function kudosOnMyActivity(ownerId: string, externalId: string): Promise<ApiKudosGivers> {
  const w = await useDb().query.intervalsIcuWorkouts.findFirst({
    where: and(
      eq(schema.intervalsIcuWorkouts.userId, ownerId),
      eq(schema.intervalsIcuWorkouts.externalId, externalId),
      liveWorkouts(),
    ),
    columns: { id: true },
  })
  if (!w) return { count: 0, names: [] }
  const rows = await useDb()
    .select({ userId: schema.activityKudos.userId })
    .from(schema.activityKudos)
    .where(eq(schema.activityKudos.workoutId, w.id))
    .orderBy(schema.activityKudos.createdAt)
  const people = await getPeople(rows.map((r) => r.userId))
  return {
    count: rows.length,
    names: rows.map((r) => people.get(r.userId)?.name.trim().split(/\s+/)[0]).filter((n): n is string => !!n),
  }
}
