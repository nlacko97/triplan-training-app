import { and, asc, desc, eq, inArray, type SQL } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import type { CoachNoteRow } from '../../db/schema/notes'
import type { ApiNote, NoteCreateInput, NoteKind, NoteSource, NoteUpdateInput } from '~~/shared/schemas/notes'

/**
 * Athlete notebook CRUD. Every function takes the owner's userId and scopes
 * its query by it, so one athlete can never read or edit another's notes.
 * Notes are archived, never deleted.
 */

export function toApiNote(row: CoachNoteRow, today: string): ApiNote {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    effectiveDate: row.effectiveDate,
    expiresAt: row.expiresAt,
    source: row.source,
    status: row.status,
    expired: row.expiresAt !== null && row.expiresAt < today,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export type NoteFilter = {
  status?: 'active' | 'archived' | 'all'
  kinds?: NoteKind[]
}

export async function listNotes(userId: string, today: string, filter: NoteFilter = {}): Promise<ApiNote[]> {
  const N = schema.coachNotes
  const where: SQL[] = [eq(N.userId, userId)]
  const status = filter.status ?? 'active'
  if (status !== 'all') where.push(eq(N.status, status))
  if (filter.kinds?.length) where.push(inArray(N.kind, filter.kinds))
  const rows = await useDb()
    .select()
    .from(N)
    .where(and(...where))
    .orderBy(asc(N.kind), desc(N.effectiveDate), desc(N.updatedAt))
  return rows.map((r) => toApiNote(r, today))
}

export async function createNote(
  userId: string,
  input: NoteCreateInput,
  source: NoteSource,
  today: string,
): Promise<ApiNote> {
  const [row] = await useDb()
    .insert(schema.coachNotes)
    .values({
      userId,
      kind: input.kind,
      title: input.title,
      body: input.body ?? '',
      effectiveDate: input.effectiveDate ?? null,
      expiresAt: input.expiresAt ?? null,
      source,
    })
    .returning()
  return toApiNote(row!, today)
}

/** Patch a note. Returns null when it doesn't exist or belongs to someone else. */
export async function updateNote(
  userId: string,
  id: number,
  patch: NoteUpdateInput,
  today: string,
): Promise<ApiNote | null> {
  const N = schema.coachNotes
  const set: Partial<typeof N.$inferInsert> = { updatedAt: new Date() }
  if (patch.kind !== undefined) set.kind = patch.kind
  if (patch.title !== undefined) set.title = patch.title
  if (patch.body !== undefined) set.body = patch.body
  if (patch.effectiveDate !== undefined) set.effectiveDate = patch.effectiveDate
  if (patch.expiresAt !== undefined) set.expiresAt = patch.expiresAt
  if (patch.status !== undefined) set.status = patch.status
  const [row] = await useDb()
    .update(N)
    .set(set)
    .where(and(eq(N.id, id), eq(N.userId, userId)))
    .returning()
  return row ? toApiNote(row, today) : null
}

export function archiveNote(userId: string, id: number, today: string): Promise<ApiNote | null> {
  return updateNote(userId, id, { status: 'archived' }, today)
}
