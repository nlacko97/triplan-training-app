import { and, asc, eq, like } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import type { WorkoutLibraryRow } from '../../db/schema'
import { buildIntervalsEvent, eventContentHash, type IntervalsIcuEvent } from '../sync/workoutPush'
import type { ApiLibraryPush, ApiLibraryWorkout } from '~~/shared/schemas/workouts'

export function toApiLibraryWorkout(row: WorkoutLibraryRow): ApiLibraryWorkout {
  return {
    id: row.id,
    name: row.name,
    sport: row.sport,
    text: row.text,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function findLibraryWorkout(userId: string, id: number): Promise<WorkoutLibraryRow | undefined> {
  return useDb().query.workoutLibrary.findFirst({
    where: and(eq(schema.workoutLibrary.id, id), eq(schema.workoutLibrary.userId, userId)),
  })
}

/* ───────────────────────── direct pushes (no plan) ───────────────────────── */

/** External id for a library workout pushed straight to a date. */
export function libraryExternalId(workoutId: number, date: string): string {
  return `triplan-lib-${workoutId}-${date}`
}

export function libraryEvent(row: WorkoutLibraryRow, date: string): IntervalsIcuEvent {
  return buildIntervalsEvent(
    {
      type: row.sport,
      title: row.name,
      description: null,
      durationMin: null,
      target: { workoutText: row.text },
      scheduledDate: date,
    },
    { externalId: libraryExternalId(row.id, date) },
  )
}

export async function listLibraryPushes(userId: string, row: WorkoutLibraryRow): Promise<ApiLibraryPush[]> {
  const rows = await useDb()
    .select()
    .from(schema.workoutPushes)
    .where(
      and(eq(schema.workoutPushes.userId, userId), like(schema.workoutPushes.externalId, `triplan-lib-${row.id}-%`)),
    )
    .orderBy(asc(schema.workoutPushes.eventDate))
  return rows.map((p) => ({
    date: p.eventDate,
    pushedAt: p.pushedAt.toISOString(),
    stale: eventContentHash(libraryEvent(row, p.eventDate)) !== p.contentHash,
    parseMismatch: p.parseDiffs.length > 0,
    load: p.intervalsLoad,
  }))
}
