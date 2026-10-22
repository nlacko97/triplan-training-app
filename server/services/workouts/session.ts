import { and, eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { sessionTargetSchema, type SessionTarget } from '~~/shared/schemas/plan'
import type { ApiSessionPush } from '~~/shared/schemas/plan'
import { parseWorkout } from '~~/shared/workout/parse'
import { resolveWorkout } from '~~/shared/workout/resolve'
import { workoutToBlocks } from '~~/shared/workout/blocks'
import type { WorkoutSport } from '~~/shared/workout/types'
import { getWorkoutSettings } from './settings'
import {
  buildIntervalsEvent,
  eventContentHash,
  pushExternalId,
  type EffectiveSession,
} from '../sync/workoutPush'

export class WorkoutTextError extends Error {
  readonly statusCode = 400
}

/**
 * Builder text → plan target. The text is the source of truth. `structure`
 * (blocks) and `durationMin` are derived from it so everything that reads
 * plans (week board, load preview, coach context) keeps working.
 */
export async function textToTarget(
  userId: string,
  text: string,
  sport: WorkoutSport,
  keep: Pick<SessionTarget, 'notes'> = {},
): Promise<{ target: SessionTarget; durationMin: number }> {
  const { settings, zoneCounts } = await getWorkoutSettings(userId)
  const parsed = parseWorkout(text, { sport, zoneCounts: zoneCounts[sport] })
  if (!parsed.doc.steps.length) {
    throw new WorkoutTextError('The workout has no steps intervals.icu would recognise.')
  }
  const resolved = resolveWorkout(parsed.doc, sport, settings[sport])
  const blocks = workoutToBlocks(resolved)
  const target: SessionTarget = {
    ...(keep.notes ? { notes: keep.notes } : {}),
    ...(blocks.length ? { structure: { blocks } } : {}),
    workoutText: text,
  }
  const checked = sessionTargetSchema.safeParse(target)
  if (!checked.success) throw new WorkoutTextError('Could not convert the workout for the plan.')
  return {
    target: checked.data,
    durationMin: Math.min(600, Math.max(1, Math.round(resolved.totals.duration / 60))),
  }
}

/** Push status of one effective session (null = never pushed). */
export async function sessionPushStatus(
  userId: string,
  session: EffectiveSession,
): Promise<ApiSessionPush | null> {
  const externalId = pushExternalId(session.planId, session.weekNumber, session.sessionKey)
  const row = await useDb().query.workoutPushes.findFirst({
    where: and(eq(schema.workoutPushes.userId, userId), eq(schema.workoutPushes.externalId, externalId)),
  })
  if (!row) return null
  let stale = true
  try {
    stale = eventContentHash(buildIntervalsEvent(session, { externalId })) !== row.contentHash
  } catch {
    // Not pushable any more (e.g. turned into a rest day): treat as changed.
  }
  return { pushedAt: row.pushedAt.toISOString(), stale, parseMismatch: row.parseDiffs.length > 0 }
}
