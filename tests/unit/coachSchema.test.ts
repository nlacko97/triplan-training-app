import { describe, it, expect } from 'vitest'
import {
  coachActionSchema,
  coachAssistantReplySchema,
  MAX_ACTIONS_PER_TURN,
} from '~~/shared/schemas/coach'

/**
 * Wire-format invariants for the coach. These guard against accidental schema
 * relaxation that would let the LLM produce shapes the apply engine can't
 * handle safely.
 */

describe('coachActionSchema discriminated union', () => {
  it('accepts move_session', () => {
    const r = coachActionSchema.safeParse({
      type: 'move_session',
      sessionId: 12,
      newDate: '2026-05-18',
      reason: 'feel fresh',
    })
    expect(r.success).toBe(true)
  })

  it('rejects move_session without sessionId', () => {
    const r = coachActionSchema.safeParse({
      type: 'move_session',
      newDate: '2026-05-18',
      reason: 'feel fresh',
    })
    expect(r.success).toBe(false)
  })

  it('rejects update_session with no changes', () => {
    const r = coachActionSchema.safeParse({
      type: 'update_session',
      sessionId: 1,
      changes: {},
      reason: 'no-op',
    })
    expect(r.success).toBe(false)
  })

  it('accepts add_session with target', () => {
    const r = coachActionSchema.safeParse({
      type: 'add_session',
      weekNumber: 4,
      dayOfWeek: 3,
      sessionType: 'swim',
      title: 'Easy aerobic swim',
      durationMin: 40,
      target: { zone: 'Z1' },
      reason: 'aerobic volume',
    })
    expect(r.success).toBe(true)
  })

  it('rejects invalid session type', () => {
    const r = coachActionSchema.safeParse({
      type: 'add_session',
      weekNumber: 4,
      dayOfWeek: 3,
      sessionType: 'climbing',
      title: 'mountain day',
      reason: 'fun',
    })
    expect(r.success).toBe(false)
  })

  it('rejects bad newDate format', () => {
    const r = coachActionSchema.safeParse({
      type: 'move_session',
      sessionId: 1,
      newDate: '2026/05/18',
      reason: 'x',
    })
    expect(r.success).toBe(false)
  })
})

describe('coachAssistantReplySchema', () => {
  it('caps actions at MAX_ACTIONS_PER_TURN', () => {
    const r = coachAssistantReplySchema.safeParse({
      assistantMessage: 'ok',
      detectedIntent: 'plan_change',
      actions: new Array(MAX_ACTIONS_PER_TURN + 1).fill({
        type: 'move_session',
        sessionId: 1,
        newDate: '2026-05-18',
        reason: 'x',
      }),
    })
    expect(r.success).toBe(false)
  })

  it('defaults arrays when omitted', () => {
    const r = coachAssistantReplySchema.parse({
      assistantMessage: 'ok',
      detectedIntent: 'question',
    })
    expect(r.actions).toEqual([])
    expect(r.safetyNotes).toEqual([])
    expect(r.followUpQuestions).toEqual([])
  })
})
