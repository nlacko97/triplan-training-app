import { z } from 'zod'
import { NOTE_KINDS } from './notes'

/**
 * Post-activity debriefs (server/services/debrief/, table activity_debriefs):
 * deterministic facts + a short written summary, and the athlete's
 * "how did it feel?" answer.
 */

export type DebriefHeadline = {
  /** "1:02:10 · 10.4 km · 5:58/km · HR 141 · load 62". */
  numbers: string | null
  /** What the plan had for that day, if anything. */
  planned: string | null
  /** "8 s/km faster than your last 3 similar runs, HR 2 bpm lower". */
  vsSimilar: string | null
}

export type ApiDebrief = {
  id: number
  externalId: string
  activityDate: string
  sport: string | null
  title: string | null
  status: 'queued' | 'ready' | 'failed' | 'skipped'
  headline: DebriefHeadline | null
  summary: string | null
  feel: { rpe: number | null; note: string | null; at: string } | null
  noteId: number | null
  dismissed: boolean
  createdAt: string
}

export const debriefFeelSchema = z
  .object({
    rpe: z.number().int().min(1).max(10).nullable(),
    note: z.string().trim().max(280).nullable(),
    /** Also save the note to the coach's notebook as this kind. */
    saveAs: z.enum(NOTE_KINDS).nullable().optional(),
  })
  .refine((v) => v.rpe !== null || !!v.note, { message: 'Give an RPE or a line about how it felt.' })
export type DebriefFeelInput = z.infer<typeof debriefFeelSchema>
