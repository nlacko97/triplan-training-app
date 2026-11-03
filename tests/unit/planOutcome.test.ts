import { describe, expect, it } from 'vitest'
import { doneShare, fallbackVerdict, fmtMinutes, outcomeVerdict } from '../../app/utils/plan-outcome'
import type { ApiPlanSession, ApiSessionLogEntry } from '../../shared/schemas/plan'
import type { SessionOutcome } from '../../server/services/review/types'

/** The Plan page's week ribbon colours: review outcome → plan-vs-actual verdict. */

function outcome(over: Partial<SessionOutcome>): SessionOutcome {
  return {
    sessionId: 1, sessionKey: 'k', date: '2026-10-31', dayOfWeek: 6, type: 'run', title: 'Run',
    category: 'easy', isKey: false, intent: 'easy', plannedRpe: null, plannedMin: 60, actualMin: 60,
    status: 'completed', source: 'match', matchStatus: 'matched_auto', workoutIds: ['i1'],
    actualRpe: null, zones: null, intensityCreep: false, ...over,
  }
}
function log(status: 'completed' | 'skipped', actualDurationMin: number | null = null): ApiSessionLogEntry {
  return { sessionKey: 'k', weekNumber: 1, status, actualDurationMin, rpe: null, notes: null, updatedAt: '' }
}
const session = { durationMin: 60, scheduledDate: '2026-10-31' } as ApiPlanSession

describe('outcomeVerdict', () => {
  it('maps review statuses to plan-vs-actual verdicts', () => {
    expect(outcomeVerdict(outcome({}), null)).toBe('hit')
    expect(outcomeVerdict(outcome({ intensityCreep: true }), null)).toBe('over')
    expect(outcomeVerdict(outcome({ status: 'partial', actualMin: 20 }), null)).toBe('under')
    expect(outcomeVerdict(outcome({ status: 'missed', actualMin: null }), null)).toBe('missed')
    expect(outcomeVerdict(outcome({ status: 'pending', actualMin: null }), null)).toBe('pending')
  })
  it('tells a skip from a miss', () => {
    expect(outcomeVerdict(outcome({ status: 'missed', actualMin: null }), log('skipped'))).toBe('skipped')
  })
})

describe('fallbackVerdict', () => {
  it('uses logs, and calls a past session with none missed', () => {
    expect(fallbackVerdict(session, log('completed'), '2026-11-02')).toBe('hit')
    expect(fallbackVerdict(session, log('completed', 20), '2026-11-02')).toBe('under')
    expect(fallbackVerdict(session, log('skipped'), '2026-11-02')).toBe('skipped')
    expect(fallbackVerdict(session, null, '2026-11-02')).toBe('missed')
    expect(fallbackVerdict(session, null, '2026-10-31')).toBe('pending')
  })
})

describe('doneShare / fmtMinutes', () => {
  it('fills a cut-short block only as far as it got', () => {
    expect(doneShare('hit', 60, 70)).toBe(1)
    expect(doneShare('under', 60, 30)).toBe(0.5)
    expect(doneShare('missed', 60, null)).toBe(0)
  })
  it('formats minutes', () => {
    expect(fmtMinutes(52)).toBe('52m')
    expect(fmtMinutes(195)).toBe('3h15')
    expect(fmtMinutes(null)).toBe('0m')
  })
})
