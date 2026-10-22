import { describe, it, expect } from 'vitest'
import { buildPreview, enforceBrickConsistency } from '../../server/services/coach/apply'
import type { PlanSlice, PlanSliceSession, PlanSliceWeek } from '../../server/services/coach/types'

/**
 * Unit-level apply tests. These cover the pure functions (preview builder,
 * brick consistency) — integration tests against the DB would belong in an
 * e2e suite once we wire one up for the coach.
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

function slc(sessions: PlanSliceSession[]): PlanSlice {
  const week: PlanSliceWeek = {
    weekNumber: 1,
    phase: 'base',
    targetMinutes: null,
    focus: null,
    isRaceWeek: false,
    weekStartDate: '2026-05-11',
    sessions,
  }
  return {
    planId: 1,
    startDate: '2026-05-11',
    endDate: '2026-05-17',
    weeksCount: 1,
    weeks: [week],
    raceWeeks: new Set(),
  }
}

describe('buildPreview', () => {
  it('builds an ADD preview with proposed-only fields', () => {
    const preview = buildPreview(
      {
        type: 'add_session',
        weekNumber: 1,
        dayOfWeek: 3,
        sessionType: 'swim',
        title: 'Aerobic swim',
        durationMin: 40,
        reason: 'x',
      },
      slc([]),
    )
    expect(preview.current).toBeNull()
    expect(preview.proposed?.title).toBe('Aerobic swim')
    expect(preview.proposed?.type).toBe('swim')
  })

  it('builds a DELETE preview with current-only fields', () => {
    const preview = buildPreview(
      { type: 'delete_session', sessionId: 10, reason: 'remove' },
      slc([s(10, { source: 'custom', title: 'Extra ride' })]),
    )
    expect(preview.current?.title).toBe('Extra ride')
    expect(preview.proposed).toBeNull()
  })

  it('previews a DELETE for a plan-source (AI) session', () => {
    // Plan sessions are now removable (soft-delete in apply). The preview must
    // still render a clean removal — current populated, proposed null.
    const preview = buildPreview(
      { type: 'delete_session', sessionId: 10, reason: 'remove the long run' },
      slc([s(10, { source: 'plan', title: 'Long run' })]),
    )
    expect(preview.current?.title).toBe('Long run')
    expect(preview.proposed).toBeNull()
    expect(preview.summary).toMatch(/delete/i)
  })

  it('shows duration diff for update_session', () => {
    const preview = buildPreview(
      {
        type: 'update_session',
        sessionId: 10,
        changes: { durationMin: 90 },
        reason: 'longer',
      },
      slc([s(10, { durationMin: 60 })]),
    )
    expect(preview.current?.durationMin).toBe(60)
    expect(preview.proposed?.durationMin).toBe(90)
    expect(preview.summary).toMatch(/duration/i)
  })

  it('shows new date for move_session', () => {
    const preview = buildPreview(
      { type: 'move_session', sessionId: 10, newDate: '2026-05-15', reason: 'x' },
      slc([s(10, { scheduledDate: '2026-05-17' })]),
    )
    expect(preview.current?.scheduledDate).toBe('2026-05-17')
    expect(preview.proposed?.scheduledDate).toBe('2026-05-15')
  })
})

describe('enforceBrickConsistency', () => {
  it('rewrites durationMin = bike + run for bricks', () => {
    const out = enforceBrickConsistency({
      type: 'brick',
      durationMin: 999,
      target: {
        bike: { duration: 45 },
        run: { duration: 20 },
      } as never,
    })
    expect(out.durationMin).toBe(65)
  })

  it('leaves non-brick types alone', () => {
    const out = enforceBrickConsistency({
      type: 'run',
      durationMin: 50,
      target: { bike: { duration: 99 } } as never,
    })
    expect(out.durationMin).toBe(50)
  })

  it('leaves bricks untouched when one leg is missing', () => {
    const out = enforceBrickConsistency({
      type: 'brick',
      durationMin: 70,
      target: { bike: { duration: 45 } } as never,
    })
    expect(out.durationMin).toBe(70)
  })
})
