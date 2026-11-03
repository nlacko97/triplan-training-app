import { describe, expect, it } from 'vitest'
import {
  reconcilePlanSessions,
  buildEffectivePlannedSessions,
  buildWorkoutCandidateIndex,
  THRESHOLDS,
  type PlannedSessionInput,
  type WorkoutInput,
} from '../../server/services/reconcile/engine'

/**
 * Reconciliation engine tests — ported from v2's behavior. All examples are
 * realistic shapes that mirror the data shape coming out of the
 * intervals.icu sync + plan_sessions tables.
 */

const TODAY = '2025-05-15'

function plannedRun(date: string, overrides: Partial<PlannedSessionInput> = {}): PlannedSessionInput {
  return {
    sessionId: overrides.sessionId ?? `run_${date}`,
    weekNumber: overrides.weekNumber ?? 1,
    sessionDate: date,
    type: 'run',
    title: 'Easy run',
    plannedDurationMin: 60,
    plannedDistanceKm: 10,
    ...overrides,
  }
}

function runWorkout(id: string, date: string, overrides: Partial<WorkoutInput> = {}): WorkoutInput {
  return {
    id,
    type: 'run',
    title: 'Morning run',
    date,
    startTime: `${date}T07:30:00`,
    durationMin: 62,
    distanceKm: 10.4,
    avgHr: 145,
    avgPower: null,
    trainingLoad: 55,
    rpe: null,
    ...overrides,
  }
}

describe('reconciliation engine', () => {
  it('auto-matches an exact same-day same-type workout', () => {
    const result = reconcilePlanSessions({
      plannedSessions: [plannedRun('2025-05-14')],
      workouts: [runWorkout('w1', '2025-05-14')],
      todayIso: TODAY,
    })
    const match = result.matches['run_2025-05-14_1']
    expect(match).toBeDefined()
    expect(match?.status).toBe('matched_auto')
    expect(match?.primaryWorkoutId).toBe('w1')
    expect(match?.confidence).toBeGreaterThanOrEqual(THRESHOLDS.auto)
    expect(result.summary.autoMatched).toBe(1)
  })

  it('produces a review match when type matches but duration is far off', () => {
    const result = reconcilePlanSessions({
      plannedSessions: [plannedRun('2025-05-14', { plannedDurationMin: 60 })],
      workouts: [runWorkout('w1', '2025-05-14', { durationMin: 30, title: 'Quick jog' })],
      todayIso: TODAY,
    })
    const match = result.matches['run_2025-05-14_1']
    expect(match?.status).toBe('matched_review')
    expect(result.summary.reviewRequired).toBe(1)
    expect(Object.values(result.tasks).some((t) => t.type === 'review_match')).toBe(true)
  })

  it('refuses to match a swim against a planned run', () => {
    const swim: WorkoutInput = { ...runWorkout('w1', '2025-05-14'), type: 'swim', title: '1500m freestyle' }
    const result = reconcilePlanSessions({
      plannedSessions: [plannedRun('2025-05-14')],
      workouts: [swim],
      todayIso: TODAY,
    })
    const match = result.matches['run_2025-05-14_1']
    expect(match?.status).toBe('unmatched')
  })

  it('never double-assigns a single workout to two sessions', () => {
    const result = reconcilePlanSessions({
      plannedSessions: [
        plannedRun('2025-05-14', { sessionId: 'tue_run', title: 'Tempo run' }),
        plannedRun('2025-05-14', { sessionId: 'tue_run2', title: 'Easy run' }),
      ],
      workouts: [runWorkout('w1', '2025-05-14', { title: 'Tempo run', durationMin: 60 })],
      todayIso: TODAY,
    })
    const matched = Object.values(result.matches).filter((m) => m.primaryWorkoutId === 'w1')
    expect(matched.length).toBe(1)
    expect(result.summary.unmatched).toBe(1)
  })

  it('respects manual_override_locked when a log has rpe/notes', () => {
    const result = reconcilePlanSessions({
      plannedSessions: [plannedRun('2025-05-14')],
      workouts: [runWorkout('w1', '2025-05-14')],
      manualLogs: [
        {
          sessionKey: 'run_2025-05-14_1',
          weekNumber: 1,
          rpe: 7,
          notes: 'Felt fine',
        },
      ],
      todayIso: TODAY,
    })
    const match = result.matches['run_2025-05-14_1']
    expect(match?.status).toBe('manual_locked')
    expect(match?.reasonCodes).toContain('manual_override_locked')
  })

  it('builds a brick composite match for bike + run on the same day', () => {
    const result = reconcilePlanSessions({
      plannedSessions: [
        {
          sessionId: 'sat_brick',
          weekNumber: 1,
          sessionDate: '2025-05-17',
          type: 'brick',
          title: 'Brick: bike + transition run',
          plannedDurationMin: 120,
        },
      ],
      workouts: [
        {
          id: 'b1',
          type: 'bike',
          title: 'Long ride',
          date: '2025-05-17',
          startTime: '2025-05-17T08:00:00',
          durationMin: 90,
          distanceKm: 35,
        },
        {
          id: 'r1',
          type: 'run',
          title: 'Brick run',
          date: '2025-05-17',
          startTime: '2025-05-17T09:35:00',
          durationMin: 30,
          distanceKm: 5,
        },
      ],
      todayIso: TODAY,
    })
    const match = result.matches['sat_brick_1']
    expect(match?.status).toBe('matched_auto')
    expect(match?.candidateWorkoutIds).toEqual(['b1', 'r1'])
  })

  it('emits a confirm_skip task when an unmatched session is in the past', () => {
    const result = reconcilePlanSessions({
      plannedSessions: [plannedRun('2025-05-10')],
      workouts: [],
      todayIso: TODAY,
    })
    const tasks = Object.values(result.tasks)
    expect(tasks.some((t) => t.type === 'confirm_skip')).toBe(true)
  })

  it('emits missing_rpe task when an auto match has no synced or manual rpe', () => {
    const result = reconcilePlanSessions({
      plannedSessions: [plannedRun('2025-05-14')],
      workouts: [runWorkout('w1', '2025-05-14')],
      todayIso: TODAY,
    })
    const tasks = Object.values(result.tasks)
    expect(tasks.some((t) => t.type === 'missing_rpe')).toBe(true)
  })

  it('respects rejected_review reason on re-run', () => {
    const result = reconcilePlanSessions({
      plannedSessions: [plannedRun('2025-05-14')],
      workouts: [runWorkout('w1', '2025-05-14')],
      existingMatches: {
        'run_2025-05-14_1': {
          sessionKey: 'run_2025-05-14_1',
          sessionId: 'run_2025-05-14',
          weekNumber: 1,
          status: 'unmatched',
          confidence: 0.9,
          primaryWorkoutId: null,
          secondaryWorkoutId: null,
          candidateWorkoutIds: ['w1'],
          reasonCodes: ['rejected_review'],
          algorithmVersion: 'recon-v1.2.0',
          matchedAt: null,
          updatedAt: TODAY,
        },
      },
      todayIso: TODAY,
    })
    const match = result.matches['run_2025-05-14_1']
    expect(match?.status).toBe('unmatched')
    expect(match?.reasonCodes).toContain('rejected_review')
  })

  it('rounds outcome adherence based on planned vs actual duration', () => {
    const result = reconcilePlanSessions({
      plannedSessions: [plannedRun('2025-05-14', { plannedDurationMin: 60, plannedDistanceKm: 10 })],
      workouts: [runWorkout('w1', '2025-05-14', { durationMin: 60, distanceKm: 10 })],
      todayIso: TODAY,
    })
    const outcome = result.outcomes[0]
    expect(outcome?.adherenceStatus).toBe('on_target')
    expect(outcome?.adherenceScore).toBe(100)
  })

  it('builds normalized planned sessions and drops rest days', () => {
    const planned = buildEffectivePlannedSessions([
      plannedRun('2025-05-14'),
      { sessionId: 'rest1', weekNumber: 1, sessionDate: '2025-05-15', type: 'rest', title: 'Rest' },
    ])
    expect(planned).toHaveLength(1)
    expect(planned[0]?.sessionType).toBe('run')
  })

  it('builds a workout index keyed by id, type, and date', () => {
    const index = buildWorkoutCandidateIndex([
      runWorkout('w1', '2025-05-14'),
      runWorkout('w2', '2025-05-15'),
    ])
    expect(index.workouts).toHaveLength(2)
    expect(index.byId['w1']?.workoutId).toBe('w1')
    expect(index.byType['run']).toHaveLength(2)
    expect(index.byDate['2025-05-14']).toHaveLength(1)
  })

  it('attaches the best free activity to a session ticked done before anything was paired', () => {
    const result = reconcilePlanSessions({
      plannedSessions: [plannedRun('2025-05-14')],
      workouts: [runWorkout('w1', '2025-05-14')],
      manualLogs: [{ sessionKey: 'run_2025-05-14_1', weekNumber: 1, completed: true }],
      todayIso: TODAY,
    })
    const match = result.matches['run_2025-05-14_1']
    expect(match?.status).toBe('manual_locked')
    expect(match?.primaryWorkoutId).toBe('w1')
    expect(match?.reasonCodes).toContain('attached_to_log')
  })

  it("never gives a locked session's activity to another session", () => {
    const result = reconcilePlanSessions({
      plannedSessions: [plannedRun('2025-05-14', { sessionId: 'a' }), plannedRun('2025-05-14', { sessionId: 'b' })],
      workouts: [runWorkout('w1', '2025-05-14')],
      manualLogs: [{ sessionKey: 'a_1', weekNumber: 1, completed: true, rpe: 6 }],
      existingMatches: {
        a_1: {
          sessionKey: 'a_1', sessionId: 'a', weekNumber: 1, status: 'manual_locked', confidence: 0.9,
          primaryWorkoutId: 'w1', secondaryWorkoutId: null, candidateWorkoutIds: ['w1'], reasonCodes: [],
          algorithmVersion: 'x', matchedAt: null, updatedAt: TODAY,
        },
      },
      todayIso: TODAY,
    })
    expect(result.matches['a_1']?.primaryWorkoutId).toBe('w1')
    expect(result.matches['b_1']?.primaryWorkoutId).toBeNull()
  })

  it('ignores a much shorter activity on another day', () => {
    const result = reconcilePlanSessions({
      plannedSessions: [plannedRun('2025-05-12', { plannedDurationMin: 40, type: 'strength', title: 'Gym A' })],
      workouts: [runWorkout('w1', '2025-05-14', { type: 'strength', durationMin: 14, distanceKm: null })],
      todayIso: TODAY,
    })
    expect(result.matches['run_2025-05-12_1']?.status).toBe('unmatched')
  })
})
