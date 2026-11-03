import { describe, expect, it } from 'vitest'
import { mergePlanSessions, type MergeableSessionRow } from '../../server/utils/plan-merge'
import { buildReconcilePlanned, testSport } from '../../server/services/reconcile/planned'
import { fromDbTaskId, toDbTaskId, dbTaskIdFor } from '../../server/services/reconcile/ids'
import { reconcilePlanSessions, type WorkoutInput } from '../../server/services/reconcile/engine'

/**
 * Override/move merge feeding the reconciler: coach soft-deletes, type swaps,
 * and schedule moves must be reflected before the engine sees the plan.
 */

const WINDOW = { start: '2025-05-01', end: '2025-05-29' }

function session(overrides: Partial<MergeableSessionRow> = {}): MergeableSessionRow {
  return {
    sessionKey: 'sat_long_run',
    weekNumber: 2,
    source: 'plan',
    scheduledDate: '2025-05-10',
    dayOfWeek: 6,
    type: 'run',
    title: 'Long run',
    description: 'Easy aerobic',
    durationMin: 90,
    target: { distanceKm: 16 },
    ...overrides,
  }
}

function bikeWorkout(id: string, date: string): WorkoutInput {
  return {
    id,
    type: 'bike',
    title: 'Endurance ride',
    date,
    startTime: `${date}T08:00:00`,
    durationMin: 120,
    distanceKm: 55,
    avgHr: 135,
    avgPower: 180,
    trainingLoad: 90,
    rpe: null,
  }
}

describe('mergePlanSessions', () => {
  it('drops soft-deleted sessions', () => {
    const merged = mergePlanSessions(
      [session(), session({ sessionKey: 'tue_swim', type: 'swim', scheduledDate: '2025-05-06' })],
      [{ sessionKey: 'sat_long_run', weekNumber: 2, payload: { deleted: true } }],
      [],
    )
    expect(merged.map((s) => s.sessionKey)).toEqual(['tue_swim'])
  })

  it('only matches overrides on the same week', () => {
    const merged = mergePlanSessions(
      [session()],
      [{ sessionKey: 'sat_long_run', weekNumber: 3, payload: { deleted: true } }],
      [],
    )
    expect(merged).toHaveLength(1)
    expect(merged[0]?.overridden).toBe(false)
  })

  it('applies type/duration/target overrides and falls back on null', () => {
    const [s] = mergePlanSessions(
      [session()],
      [
        {
          sessionKey: 'sat_long_run',
          weekNumber: 2,
          payload: {
            type: 'bike',
            durationMin: 120,
            target: { distanceKm: 55 },
            description: null,
          },
        },
      ],
      [],
    )
    expect(s?.type).toBe('bike')
    expect(s?.durationMin).toBe(120)
    expect(s?.target).toEqual({ distanceKm: 55 })
    expect(s?.title).toBe('Long run')
    expect(s?.description).toBe('Easy aerobic')
    expect(s?.overridden).toBe(true)
  })

  it('applies moves to plan rows only and recomputes day of week', () => {
    const merged = mergePlanSessions(
      [
        session(),
        session({ sessionKey: 'custom_1', source: 'custom', scheduledDate: '2025-05-12' }),
      ],
      [],
      [
        { sessionKey: 'sat_long_run', weekNumber: 2, newDate: '2025-05-11' },
        { sessionKey: 'custom_1', weekNumber: 2, newDate: '2025-05-20' },
      ],
    )
    const moved = merged.find((s) => s.sessionKey === 'sat_long_run')
    const custom = merged.find((s) => s.sessionKey === 'custom_1')
    expect(moved?.scheduledDate).toBe('2025-05-11')
    expect(moved?.originalDate).toBe('2025-05-10')
    expect(moved?.dayOfWeek).toBe(7)
    expect(moved?.moved).toBe(true)
    expect(custom?.scheduledDate).toBe('2025-05-12')
    expect(custom?.overridden).toBe(false)
  })
})

describe('buildReconcilePlanned', () => {
  it('drops soft-deleted sessions and reports them for task GC', () => {
    const { planned, deletedKeys } = buildReconcilePlanned(
      [session()],
      [{ sessionKey: 'sat_long_run', weekNumber: 2, payload: { deleted: true } }],
      [],
      WINDOW,
    )
    expect(planned).toHaveLength(0)
    expect([...deletedKeys]).toEqual(['sat_long_run_2'])
  })

  it('includes a session moved into the window from outside it', () => {
    const { planned } = buildReconcilePlanned(
      [session({ scheduledDate: '2025-04-20' })],
      [],
      [{ sessionKey: 'sat_long_run', weekNumber: 2, newDate: '2025-05-03' }],
      WINDOW,
    )
    expect(planned).toHaveLength(1)
    expect(planned[0]?.sessionDate).toBe('2025-05-03')
  })

  it('excludes a session moved out of the window and flags future moves', () => {
    const { planned, futureKeys } = buildReconcilePlanned(
      [session()],
      [],
      [{ sessionKey: 'sat_long_run', weekNumber: 2, newDate: '2025-06-15' }],
      WINDOW,
    )
    expect(planned).toHaveLength(0)
    expect([...futureKeys]).toEqual(['sat_long_run_2'])
  })

  it('skips rest days and maps target distance', () => {
    const { planned } = buildReconcilePlanned(
      [session(), session({ sessionKey: 'mon_rest', type: 'rest', scheduledDate: '2025-05-05' })],
      [],
      [],
      WINDOW,
    )
    expect(planned).toEqual([
      {
        sessionId: 'sat_long_run',
        weekNumber: 2,
        sessionDate: '2025-05-10',
        type: 'run',
        title: 'Long run',
        plannedDurationMin: 90,
        plannedDistanceKm: 16,
      },
    ])
  })

  it('a run swapped to a bike by the coach matches the bike ride', () => {
    const rows = [session()]
    const ride = bikeWorkout('w1', '2025-05-10')

    const raw = buildReconcilePlanned(rows, [], [], WINDOW)
    const rawResult = reconcilePlanSessions({
      plannedSessions: raw.planned,
      workouts: [ride],
      todayIso: '2025-05-15',
    })
    expect(rawResult.matches['sat_long_run_2']?.status).not.toBe('matched_auto')

    const swapped = buildReconcilePlanned(
      rows,
      [
        {
          sessionKey: 'sat_long_run',
          weekNumber: 2,
          payload: {
            type: 'bike',
            title: 'Endurance ride',
            durationMin: 120,
            target: { distanceKm: 55 },
          },
        },
      ],
      [],
      WINDOW,
    )
    const result = reconcilePlanSessions({
      plannedSessions: swapped.planned,
      workouts: [ride],
      todayIso: '2025-05-15',
    })
    expect(result.matches['sat_long_run_2']?.status).toBe('matched_auto')
    expect(result.matches['sat_long_run_2']?.primaryWorkoutId).toBe('w1')
  })
})

describe('reconcile task ids', () => {
  it('namespaces engine ids by plan and round-trips legacy ids', () => {
    const id = dbTaskIdFor(7, 'review_match', 'sat_long_run_2')
    expect(id).toBe('p7:task_review_match_sat_long_run_2')
    expect(fromDbTaskId(id)).toBe('task_review_match_sat_long_run_2')
    expect(fromDbTaskId('task_confirm_skip_x_1')).toBe('task_confirm_skip_x_1')
    expect(toDbTaskId(1, 'a')).not.toBe(toDbTaskId(2, 'a'))
  })
})

describe('testSport', () => {
  it('reads the sport of a test session from its words', () => {
    expect(testSport('FTP test — 20′ TT on the trainer')).toBe('bike')
    expect(testSport('5k TT — Cluj Arena 9:00')).toBe('run')
    expect(testSport('CSS test 400 + 200')).toBe('swim')
    expect(testSport('Critical speed 3k + 800')).toBe('run')
    expect(testSport('Benchmark')).toBeNull()
  })
})
