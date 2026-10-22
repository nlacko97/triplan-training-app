import { describe, expect, it } from 'vitest'
import { noteCreateSchema, noteUpdateSchema } from '../../shared/schemas/notes'
import { toApiNote } from '../../server/services/notes/service'
import { weekNoteBody } from '../../server/services/coachTools/apply'
import { proposalSchema } from '../../server/services/coachTools/tools/proposals'
import type { CoachNoteRow } from '../../server/db/schema/notes'

const row = (p: Partial<CoachNoteRow> = {}): CoachNoteRow => ({
  id: 1,
  userId: 'u1',
  kind: 'agreed_plan',
  title: 'Week of 2026-10-19',
  body: '',
  effectiveDate: '2026-10-19',
  expiresAt: '2026-10-25',
  source: 'coach',
  status: 'active',
  createdAt: new Date('2026-10-19T08:00:00Z'),
  updatedAt: new Date('2026-10-19T08:00:00Z'),
  ...p,
})

describe('note schemas', () => {
  it('accepts a minimal note and rejects bad kinds and dates', () => {
    expect(noteCreateSchema.parse({ kind: 'goal', title: ' Sub-11 ' })).toEqual({ kind: 'goal', title: 'Sub-11', body: '' })
    expect(noteCreateSchema.safeParse({ kind: 'diary', title: 'x' }).success).toBe(false)
    expect(noteCreateSchema.safeParse({ kind: 'goal', title: 'x', effectiveDate: '19/10/2026' }).success).toBe(false)
    expect(noteCreateSchema.safeParse({ kind: 'goal', title: '' }).success).toBe(false)
  })

  it('allows partial updates and restoring', () => {
    expect(noteUpdateSchema.parse({ status: 'active' })).toEqual({ status: 'active' })
    expect(noteUpdateSchema.safeParse({ status: 'deleted' }).success).toBe(false)
  })
})

describe('toApiNote', () => {
  it('marks notes past their expiry against the athlete today', () => {
    expect(toApiNote(row(), '2026-10-25').expired).toBe(false)
    expect(toApiNote(row(), '2026-10-26').expired).toBe(true)
    expect(toApiNote(row({ expiresAt: null }), '2030-01-01').expired).toBe(false)
  })
})

describe('accepted week proposals', () => {
  it('re-validates the proposal and renders a readable note body', () => {
    const p = proposalSchema.parse({
      type: 'week',
      weekOf: '2026-10-26',
      rationale: 'Deload with tests.',
      sessions: [
        { date: '2026-10-27', type: 'bike', title: 'FTP test', durationMin: 60, intensity: 'hard', workoutText: '- 20m 100%\n- 10m 50%' },
        { date: '2026-10-26', type: 'swim', title: 'Aerobic swim', durationMin: 50, intensity: 'easy' },
      ],
    })
    if (p.type !== 'week') throw new Error('expected week')
    const body = weekNoteBody(p)
    expect(body).toContain("- Tue 2026-10-27: bike 60' (hard) FTP test. `- 20m 100% / - 10m 50%`")
    expect(body.endsWith('Why: Deload with tests.')).toBe(true)
    expect(proposalSchema.safeParse({ type: 'note', kind: 'goal' }).success).toBe(false)
  })
})
