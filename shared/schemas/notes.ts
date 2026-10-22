import { z } from 'zod'

/**
 * Athlete notebook ("What my coach knows"). Shared by the REST endpoints, the
 * Settings page and the coach tools (`get_notes`, `propose_note`).
 * Mirrors server/db/schema/notes.ts.
 */
export const NOTE_KINDS = [
  'test_result',
  'calibration',
  'injury',
  'preference',
  'constraint',
  'agreed_plan',
  'external_coach_plan',
  'goal',
] as const
export type NoteKind = (typeof NOTE_KINDS)[number]

export const NOTE_SOURCES = ['user', 'coach', 'import'] as const
export type NoteSource = (typeof NOTE_SOURCES)[number]

export const NOTE_STATUSES = ['active', 'archived'] as const
export type NoteStatus = (typeof NOTE_STATUSES)[number]

/** UI labels, in the order the Settings page groups them. */
export const NOTE_KIND_LABELS: Record<NoteKind, string> = {
  goal: 'Goals',
  test_result: 'Test results',
  calibration: 'Calibrations',
  injury: 'Injuries & niggles',
  constraint: 'Constraints',
  preference: 'Preferences',
  agreed_plan: 'Agreed plans',
  external_coach_plan: "External coach's plan",
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')

export const noteCreateSchema = z.object({
  kind: z.enum(NOTE_KINDS),
  title: z.string().trim().min(1).max(160),
  body: z.string().max(8000).default(''),
  effectiveDate: isoDate.nullable().optional(),
  expiresAt: isoDate.nullable().optional(),
})
export type NoteCreateInput = z.infer<typeof noteCreateSchema>

export const noteUpdateSchema = noteCreateSchema.partial().extend({
  status: z.enum(NOTE_STATUSES).optional(),
})
export type NoteUpdateInput = z.infer<typeof noteUpdateSchema>

/** Wire shape returned by /api/notes. */
export type ApiNote = {
  id: number
  kind: NoteKind
  title: string
  body: string
  effectiveDate: string | null
  expiresAt: string | null
  source: NoteSource
  status: NoteStatus
  /** expiresAt is before the athlete's today. */
  expired: boolean
  createdAt: string
  updatedAt: string
}
