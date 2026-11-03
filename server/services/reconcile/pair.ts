import { and, eq, gte, lte, or } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { addDaysIso } from '~~/shared/planRules'
import { RECONCILIATION_ALGORITHM_VERSION } from './engine'

/**
 * The athlete pairs a synced workout with a planned session by hand (the
 * engine missed it: a 5k TT logged as "Track Running", an optional run done as
 * a ride). Stored as `matched_auto` + `accepted_review`, which the engine keeps
 * on every later run; whichever session held that workout before lets it go.
 * A "skipped" mark on the session is cleared: pairing says it happened.
 */

export const reconKey = (sessionKey: string, weekNumber: number) => `${sessionKey}_${weekNumber}`

export type PairCandidate = {
  externalId: string
  sport: string | null
  title: string
  date: string
  durationMin: number | null
  /** Title of the session this workout is paired with now, if any. */
  pairedWith: string | null
}

/** Workouts within a day of `date`, with what each is paired to in this plan. */
export async function listPairCandidates(userId: string, planId: number, date: string): Promise<PairCandidate[]> {
  const db = useDb()
  const [rows, matches, sessions] = await Promise.all([
    db.query.intervalsIcuWorkouts.findMany({
      columns: { externalId: true, workoutDate: true, sportType: true, payload: true },
      where: and(
        userLiveWorkouts(userId),
        gte(schema.intervalsIcuWorkouts.workoutDate, addDaysIso(date, -1)),
        lte(schema.intervalsIcuWorkouts.workoutDate, addDaysIso(date, 1)),
      ),
    }),
    db.query.reconciliationMatches.findMany({
      columns: { sessionKey: true, primaryWorkoutId: true, secondaryWorkoutId: true },
      where: and(eq(schema.reconciliationMatches.userId, userId), eq(schema.reconciliationMatches.planId, planId)),
    }),
    db.query.planSessions.findMany({
      columns: { sessionKey: true, weekNumber: true, title: true },
      where: eq(schema.planSessions.planId, planId),
    }),
  ])
  const titleByKey = new Map(sessions.map((s) => [reconKey(s.sessionKey, s.weekNumber), s.title]))
  const pairedTo = new Map<string, string>()
  for (const m of matches) {
    for (const id of [m.primaryWorkoutId, m.secondaryWorkoutId]) {
      if (id) pairedTo.set(id, titleByKey.get(m.sessionKey) ?? 'another session')
    }
  }
  return rows
    .map((r) => {
      const p = r.payload as { title?: string; durationSec?: number; startTime?: string }
      return {
        externalId: r.externalId,
        sport: r.sportType,
        title: p.title ?? 'Activity',
        date: r.workoutDate ?? date,
        durationMin: typeof p.durationSec === 'number' ? Math.round(p.durationSec / 60) : null,
        pairedWith: pairedTo.get(r.externalId) ?? null,
        start: p.startTime ?? '',
      }
    })
    .sort((a, b) => (a.date === date ? 0 : 1) - (b.date === date ? 0 : 1) || a.start.localeCompare(b.start))
    .map(({ start: _start, ...c }) => c)
}

/** Pair `workoutId` with the session; any other session holding it is released. */
export async function pairWorkout(
  userId: string,
  planId: number,
  session: { sessionKey: string; weekNumber: number },
  workoutId: string,
): Promise<boolean> {
  const db = useDb()
  const workout = await db.query.intervalsIcuWorkouts.findFirst({
    columns: { externalId: true },
    where: and(userLiveWorkouts(userId), eq(schema.intervalsIcuWorkouts.externalId, workoutId)),
  })
  if (!workout) return false

  const key = reconKey(session.sessionKey, session.weekNumber)
  const now = new Date()
  await db.transaction(async (tx) => {
    const holders = await tx.query.reconciliationMatches.findMany({
      where: and(
        eq(schema.reconciliationMatches.userId, userId),
        eq(schema.reconciliationMatches.planId, planId),
        or(
          eq(schema.reconciliationMatches.primaryWorkoutId, workoutId),
          eq(schema.reconciliationMatches.secondaryWorkoutId, workoutId),
        ),
      ),
    })
    for (const h of holders) {
      if (h.sessionKey === key) continue
      // No `rejected_review`: the released session may still pair with something else.
      await tx
        .update(schema.reconciliationMatches)
        .set({ status: 'unmatched', primaryWorkoutId: null, secondaryWorkoutId: null, reasonCodes: ['released_by_manual_pair'], matchedAt: null, updatedAt: now })
        .where(eq(schema.reconciliationMatches.id, h.id))
    }
    const values = {
      status: 'matched_auto' as const,
      confidence: null,
      primaryWorkoutId: workoutId,
      secondaryWorkoutId: null,
      candidateWorkoutIds: [workoutId],
      reasonCodes: ['manual_pair', 'accepted_review'],
      algorithmVersion: RECONCILIATION_ALGORITHM_VERSION,
      matchedAt: now,
      updatedAt: now,
    }
    await tx
      .insert(schema.reconciliationMatches)
      .values({ userId, planId, sessionKey: key, weekNumber: session.weekNumber, ...values })
      .onConflictDoUpdate({
        target: [schema.reconciliationMatches.userId, schema.reconciliationMatches.planId, schema.reconciliationMatches.sessionKey],
        set: values,
      })
    await tx
      .update(schema.sessionLogs)
      .set({ skipped: false, updatedAt: now })
      .where(and(
        eq(schema.sessionLogs.userId, userId),
        eq(schema.sessionLogs.planId, planId),
        eq(schema.sessionLogs.sessionKey, session.sessionKey),
        eq(schema.sessionLogs.weekNumber, session.weekNumber),
        eq(schema.sessionLogs.skipped, true),
        eq(schema.sessionLogs.completed, false),
      ))
  })
  return true
}
