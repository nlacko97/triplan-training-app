import { describe, it, expect } from 'vitest'
import { evaluateActions } from '../../server/services/coach/policy'
import type { PlanSlice, PlanSliceSession, PlanSliceWeek } from '../../server/services/coach/types'
import type { CoachAction } from '~~/shared/schemas/coach'

/**
 * Policy engine tests. These are the highest-leverage tests in Phase 5 — they
 * encode the safety guarantees we promised the user. If any of these break,
 * the coach can mutate plans in dangerous ways.
 */

function s(id: number, overrides: Partial<PlanSliceSession> = {}): PlanSliceSession {
  return {
    id,
    sessionKey: `key_${id}`,
    weekNumber: 1,
    dayOfWeek: 1,
    scheduledDate: '2026-05-18',
    type: 'bike',
    title: 'Endurance ride',
    description: null,
    durationMin: 60,
    target: {},
    source: 'plan',
    overridden: false,
    baselineDurationMin: 60,
    ...overrides,
  }
}

function week(
  weekNumber: number,
  phase: PlanSliceWeek['phase'],
  sessions: PlanSliceSession[],
  isRaceWeek = false,
): PlanSliceWeek {
  const startIso = `2026-05-${String(11 + (weekNumber - 1) * 7).padStart(2, '0')}`
  return {
    weekNumber,
    phase,
    targetMinutes: null,
    focus: null,
    isRaceWeek,
    weekStartDate: startIso,
    sessions: sessions.map((x) => ({ ...x, weekNumber, scheduledDate: x.scheduledDate ?? startIso })),
  }
}

function slice(weeks: PlanSliceWeek[]): PlanSlice {
  const raceWeeks = new Set(weeks.filter((w) => w.isRaceWeek).map((w) => w.weekNumber))
  return {
    planId: 1,
    startDate: '2026-05-11',
    endDate: '2026-08-30',
    weeksCount: weeks.length,
    weeks,
    raceWeeks,
  }
}

describe('policy engine — happy path', () => {
  it('approves a same-week move with SAFE risk', () => {
    const slc = slice([week(1, 'base', [s(10, { dayOfWeek: 6, scheduledDate: '2026-05-16' })])])
    const action: CoachAction = {
      type: 'move_session',
      sessionId: 10,
      newDate: '2026-05-17',
      reason: 'rest Saturday',
    }
    const out = evaluateActions([action], slc)
    expect(out.actionResults[0]?.status).toBe('approved')
    expect(out.actionResults[0]?.riskLevel).toBe('low')
  })

  it('approves an update_session within the duration cap', () => {
    const slc = slice([week(1, 'base', [s(10, { type: 'run', durationMin: 60, baselineDurationMin: 60 })])])
    const out = evaluateActions(
      [
        {
          type: 'update_session',
          sessionId: 10,
          changes: { durationMin: 70 },
          reason: 'add 10 min',
        },
      ],
      slc,
    )
    expect(out.actionResults[0]?.status).toBe('approved')
  })
})

describe('policy engine — rejections', () => {
  it('rejects a run that exceeds the 180 min sport cap on the SESSION level', () => {
    const slc = slice([week(1, 'base', [s(10, { type: 'run', durationMin: 60 })])])
    const out = evaluateActions(
      [
        {
          type: 'update_session',
          sessionId: 10,
          changes: { durationMin: 200 },
          reason: 'long run',
        },
      ],
      slc,
    )
    expect(out.actionResults[0]?.status).toBe('rejected')
    expect(out.actionResults[0]?.violations.join(' ')).toMatch(/cap/i)
  })

  it('rejects add_session in a race week', () => {
    const slc = slice([week(1, 'race', [s(10)], true)])
    const out = evaluateActions(
      [
        {
          type: 'add_session',
          weekNumber: 1,
          dayOfWeek: 3,
          sessionType: 'bike',
          title: 'Extra intervals',
          durationMin: 30,
          reason: 'fitness',
        },
      ],
      slc,
    )
    expect(out.actionResults[0]?.status).toBe('rejected')
    expect(out.actionResults[0]?.violations.some((v) => /race week/i.test(v))).toBe(true)
  })

  it('rejects load increase beyond phase cap in a taper week', () => {
    // taper allows 8% bump. Baseline 300m → cap ≈ 324 + 10 = 334m
    const sessions = [
      s(1, { dayOfWeek: 2, scheduledDate: '2026-05-12', durationMin: 60, baselineDurationMin: 60 }),
      s(2, { dayOfWeek: 4, scheduledDate: '2026-05-14', durationMin: 120, baselineDurationMin: 120 }),
      s(3, { dayOfWeek: 6, scheduledDate: '2026-05-16', durationMin: 120, baselineDurationMin: 120 }),
    ]
    const slc = slice([week(1, 'taper', sessions)])
    const out = evaluateActions(
      [
        {
          type: 'update_session',
          sessionId: 3,
          changes: { durationMin: 180 },
          reason: 'longer ride',
        },
      ],
      slc,
    )
    expect(out.actionResults[0]?.status).toBe('rejected')
    expect(out.actionResults[0]?.violations.some((v) => /load cap/i.test(v))).toBe(true)
  })

  it('rejects move_session that crosses week boundary', () => {
    const sessions = [s(10, { dayOfWeek: 7, scheduledDate: '2026-05-17' })]
    const slc = slice([week(1, 'base', sessions), week(2, 'base', [])])
    const out = evaluateActions(
      [
        {
          type: 'move_session',
          sessionId: 10,
          newDate: '2026-05-19', // outside week 1 (which is May 11-17)
          reason: 'reschedule',
        },
      ],
      slc,
    )
    expect(out.actionResults[0]?.status).toBe('rejected')
    expect(out.actionResults[0]?.violations.some((v) => /same week/i.test(v))).toBe(true)
  })

  it('allows deleting a plan-source session (soft-delete, reversible)', () => {
    const slc = slice([week(1, 'base', [s(10, { source: 'plan' })])])
    const out = evaluateActions(
      [{ type: 'delete_session', sessionId: 10, reason: 'do not want it' }],
      slc,
    )
    expect(out.actionResults[0]?.status).toBe('approved')
    expect(out.actionResults[0]?.violations).toHaveLength(0)
  })

  it('allows deleting a custom-source session', () => {
    const slc = slice([week(1, 'base', [s(10, { source: 'custom' })])])
    const out = evaluateActions(
      [{ type: 'delete_session', sessionId: 10, reason: 'removed' }],
      slc,
    )
    expect(out.actionResults[0]?.status).toBe('approved')
  })

  it('flags newly-introduced same-day stacking', () => {
    const sessions = [
      s(1, {
        dayOfWeek: 2,
        scheduledDate: '2026-05-12',
        type: 'bike',
        title: 'VO2 intervals',
        durationMin: 60,
      }),
      s(2, {
        dayOfWeek: 4,
        scheduledDate: '2026-05-14',
        type: 'run',
        title: 'Threshold tempo',
        durationMin: 50,
      }),
    ]
    const slc = slice([week(1, 'build', sessions)])
    const action: CoachAction = {
      type: 'move_session',
      sessionId: 2,
      newDate: '2026-05-12', // stack on same day as VO2
      reason: 'reorganize',
    }
    const out = evaluateActions([action], slc)
    expect(out.actionResults[0]?.status).toBe('rejected')
    expect(out.actionResults[0]?.violations.some((v) => /stacked/i.test(v))).toBe(true)
  })
})

describe('policy engine — warnings vs violations', () => {
  it('warns when weekly delta is large but within phase cap', () => {
    // base phase: 18% cap. baseline 600m → cap = 708 + 10 = 718. Adding 30m → 630m (within cap).
    const sessions = [
      s(1, { durationMin: 200, baselineDurationMin: 200, dayOfWeek: 2, scheduledDate: '2026-05-12' }),
      s(2, { durationMin: 200, baselineDurationMin: 200, dayOfWeek: 4, scheduledDate: '2026-05-14' }),
      s(3, {
        type: 'bike',
        title: 'Endurance ride',
        durationMin: 200,
        baselineDurationMin: 200,
        dayOfWeek: 6,
        scheduledDate: '2026-05-16',
      }),
    ]
    const slc = slice([week(1, 'base', sessions)])
    const out = evaluateActions(
      [
        {
          type: 'update_session',
          sessionId: 3,
          changes: { durationMin: 230 },
          reason: 'a bit longer',
        },
      ],
      slc,
    )
    expect(out.actionResults[0]?.status).toBe('approved')
    expect(out.actionResults[0]?.riskLevel).toBe('medium')
    expect(out.actionResults[0]?.warnings.length).toBeGreaterThan(0)
  })

  it('flags a race-week move as REVIEW even when within cap', () => {
    const sessions = [s(10, { dayOfWeek: 6, scheduledDate: '2026-05-16' })]
    const slc = slice([week(1, 'race', sessions, true)])
    const out = evaluateActions(
      [
        {
          type: 'move_session',
          sessionId: 10,
          newDate: '2026-05-15',
          reason: 'race-day prep',
        },
      ],
      slc,
    )
    expect(out.actionResults[0]?.status).toBe('approved')
    expect(out.actionResults[0]?.riskLevel).toBe('medium')
  })
})

describe('policy engine — summary', () => {
  it('aggregates approved/rejected counts correctly', () => {
    const slc = slice([
      week(1, 'base', [
        s(1, { type: 'run', durationMin: 60, dayOfWeek: 2, scheduledDate: '2026-05-12' }),
        s(2, { type: 'run', durationMin: 60, dayOfWeek: 4, scheduledDate: '2026-05-14' }),
      ]),
    ])
    const actions: CoachAction[] = [
      {
        type: 'update_session',
        sessionId: 1,
        changes: { durationMin: 70 },
        reason: 'small bump',
      },
      {
        type: 'update_session',
        sessionId: 2,
        changes: { durationMin: 999 },
        reason: 'crazy bump',
      },
    ]
    const out = evaluateActions(actions, slc)
    expect(out.summary.total).toBe(2)
    expect(out.summary.approved).toBe(1)
    expect(out.summary.rejected).toBe(1)
    expect(out.summary.hasRejections).toBe(true)
  })
})
