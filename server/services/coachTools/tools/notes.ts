import { z } from 'zod/v4'
import { defineTool } from '../types'
import { clip, compact } from '../format'
import { NOTE_KINDS } from '~~/shared/schemas/notes'

const LIST_BODY_CHARS = 200

export const getNotes = defineTool({
  name: 'get_notes',
  kind: 'read',
  description:
    "Read the athlete's notebook (\"What my coach knows\"): test results, calibrations (e.g. trainer offsets, corrected zones), " +
    "injuries and niggles, preferences, constraints, agreed plans, an external coach's programme, goals. " +
    'These are facts the athlete confirmed: treat them as ground truth over your own estimates, and do not re-litigate settled decisions. ' +
    'Without `ids`, returns active, unexpired notes with bodies clipped; pass `ids` to read up to 5 notes in full.',
  input: z.object({
    kinds: z.array(z.enum(NOTE_KINDS)).optional().describe('Only these kinds.'),
    ids: z.array(z.number().int().positive()).max(5).optional().describe('Read these notes in full.'),
    include_expired: z.boolean().optional().describe('Also list notes past their expiry (old week plans).'),
  }),
  async handler(input, { data }) {
    const notes = await data.listNotes({ kinds: input.kinds, includeArchived: !!input.ids })
    if (input.ids?.length) {
      const want = new Set(input.ids)
      const found = notes.filter((n) => want.has(n.id))
      return compact({
        notes: found.map((n) => ({
          id: n.id,
          kind: n.kind,
          title: n.title,
          effective: n.effectiveDate,
          expires: n.expiresAt,
          status: n.status === 'archived' ? 'archived' : null,
          body: n.body,
        })),
        missing: input.ids.filter((id) => !found.some((n) => n.id === id)),
      })
    }
    const shown = notes.filter((n) => input.include_expired || !n.expired)
    return compact({
      today: data.today,
      count: shown.length,
      hiddenExpired: input.include_expired ? null : notes.length - shown.length || null,
      notes: shown.map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        effective: n.effectiveDate,
        expires: n.expiresAt,
        expired: n.expired || null,
        body: clip(n.body, LIST_BODY_CHARS),
      })),
    })
  },
})
