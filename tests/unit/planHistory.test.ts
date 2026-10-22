import { describe, it, expect } from 'vitest'
import {
  aggregateHistory,
  type TrainingHistorySummary,
} from '../../server/services/plan/history'
import { extensionCapMin } from '../../server/services/plan/generator'
import type { Activity } from '../../server/services/sync/normalize'
import type { SessionLog } from '../../server/db/schema/logs'

/**
 * History aggregator tests. Pure function, so we feed synthetic activities and
 * assert on the recency-weighted summary that feeds plan personalisation.
 */

const TODAY = '2026-05-28'

function daysAgoIso(n: number): string {
  const d = new Date(`${TODAY}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}

function act(overrides: Partial<Activity> & { date: string }): Activity {
  return {
    externalId: Math.random().toString(36).slice(2),
    source: 'intervals.icu',
    sport: 'bike',
    rawSport: null,
    title: 'Workout',
    description: null,
    startTime: null,
    durationSec: 3600,
    movingTimeSec: null,
    elapsedTimeSec: null,
    distanceM: null,
    elevationGainM: null,
    elevationLossM: null,
    elevationSource: null,
    elevationGainIntervalsM: null,
    avgHr: null,
    maxHr: null,
    hrLoad: null,
    avgPower: null,
    weightedAvgPower: null,
    powerLoad: null,
    avgSpeed: null,
    paceSecondsPerKm: null,
    gradeAdjustedPaceSecondsPerKm: null,
    avgCadence: null,
    groundContactMs: null,
    groundContactBalancePct: null,
    verticalOscillationMm: null,
    verticalRatioPct: null,
    stepLengthM: null,
    runPowerW: null,
    trainingEffectAerobic: null,
    trainingEffectAnaerobic: null,
    primaryBenefit: null,
    estSweatLossMl: null,
    avgRespirationBpm: null,
    avgTempC: null,
    swimStrokesPerLength: null,
    swimSecPerLength: null,
    swolf: null,
    swimPoolLengthM: null,
    trainingLoad: null,
    intensity: null,
    atl: null,
    ctl: null,
    tsb: null,
    calories: null,
    perceivedExertion: null,
    feel: null,
    sessionRpe: null,
    ftpAtTime: null,
    estimatedFtp: null,
    wPrime: null,
    lthr: null,
    decoupling: null,
    efficiencyFactor: null,
    polarizationIndex: null,
    hrZoneTimesSec: null,
    powerZoneTimesSec: null,
    paceZoneTimesSec: null,
    isRace: null,
    isTrainer: null,
    device: null,
    sourceApp: null,
    syncedAt: TODAY,
    ...overrides,
  }
}

function aggregate(activities: Activity[], logs: SessionLog[] = []) {
  return aggregateHistory({ activities, wellness: [], logs, todayIso: TODAY })
}

describe('aggregateHistory', () => {
  it('returns null when fewer than 3 weeks of data', () => {
    const result = aggregate([
      act({ date: daysAgoIso(3), durationSec: 3600 }),
      act({ date: daysAgoIso(10), durationSec: 3600 }),
    ])
    expect(result).toBeNull()
  })

  it('returns null for an athlete with no synced history', () => {
    expect(aggregate([])).toBeNull()
  })

  it('weights the most recent 6 weeks 2× when averaging weekly hours', () => {
    // Recent buckets (0,1,2): 10h each. Older buckets (6,7): 5h each.
    const activities = [
      act({ date: daysAgoIso(3), durationSec: 10 * 3600 }),
      act({ date: daysAgoIso(10), durationSec: 10 * 3600 }),
      act({ date: daysAgoIso(17), durationSec: 10 * 3600 }),
      act({ date: daysAgoIso(45), durationSec: 5 * 3600 }),
      act({ date: daysAgoIso(52), durationSec: 5 * 3600 }),
    ]
    const result = aggregate(activities)!
    expect(result).not.toBeNull()
    // Weighted: (10*2*3 + 5*1*2) / (2*3 + 1*2) = 70/8 = 8.75 → round1 = 8.8
    expect(result.weekly.avgHours).toBe(8.8)
    // Unweighted would be 8.0 — confirm recency pulled it up.
    expect(result.weekly.avgHours).toBeGreaterThan(8)
    expect(result.weekly.peakHours).toBe(10)
    expect(result.weeksWithData).toBe(5)
  })

  it('computes per-sport longest session and share of total', () => {
    const activities = [
      act({ date: daysAgoIso(2), sport: 'bike', durationSec: 180 * 60 }),
      act({ date: daysAgoIso(9), sport: 'bike', durationSec: 120 * 60 }),
      act({ date: daysAgoIso(16), sport: 'run', durationSec: 60 * 60 }),
      act({ date: daysAgoIso(23), sport: 'swim', durationSec: 45 * 60 }),
    ]
    const result = aggregate(activities)!
    expect(result.perSport.bike.longestSessionMin).toBe(180)
    expect(result.perSport.run.longestSessionMin).toBe(60)
    expect(result.perSport.swim.longestSessionMin).toBe(45)
    // Bike dominates total minutes (300 of 405).
    expect(result.perSport.bike.shareOfTotalPct).toBeGreaterThan(60)
  })

  it('detects recent races from the isRace flag', () => {
    const activities = [
      act({ date: daysAgoIso(2), durationSec: 3600 }),
      act({ date: daysAgoIso(9), durationSec: 3600 }),
      act({ date: daysAgoIso(16), durationSec: 3600 }),
      act({ date: daysAgoIso(23), sport: 'run', durationSec: 240 * 60, isRace: true }),
    ]
    const result = aggregate(activities)!
    expect(result.recentRaces).toHaveLength(1)
    expect(result.recentRaces[0]!.sport).toBe('run')
    expect(result.recentRaces[0]!.durationMin).toBe(240)
    expect(result.recentRaces[0]!.daysBeforeToday).toBe(23)
  })

  it('classifies intensity distribution when intensity factors are present', () => {
    const activities = [
      act({ date: daysAgoIso(2), durationSec: 60 * 60, intensity: 0.6 }), // easy
      act({ date: daysAgoIso(9), durationSec: 60 * 60, intensity: 0.8 }), // moderate
      act({ date: daysAgoIso(16), durationSec: 60 * 60, intensity: 0.95 }), // hard
    ]
    const result = aggregate(activities)!
    expect(result.intensity).not.toBeNull()
    expect(result.intensity!.easyPct).toBeCloseTo(33, 0)
    expect(result.intensity!.moderatePct).toBeCloseTo(33, 0)
    expect(result.intensity!.hardPct).toBeCloseTo(33, 0)
  })

  it('returns null intensity when too few activities carry intensity data', () => {
    const activities = [
      act({ date: daysAgoIso(2), durationSec: 60 * 60 }),
      act({ date: daysAgoIso(9), durationSec: 60 * 60 }),
      act({ date: daysAgoIso(16), durationSec: 60 * 60 }),
    ]
    expect(aggregate(activities)!.intensity).toBeNull()
  })

  it('reads current CTL from the most recent activity and trends it', () => {
    const activities = [
      act({ date: daysAgoIso(20), durationSec: 3600, ctl: 50 }),
      act({ date: daysAgoIso(10), durationSec: 3600, ctl: 55 }),
      act({ date: daysAgoIso(2), durationSec: 3600, ctl: 60 }),
    ]
    const result = aggregate(activities)!
    expect(result.form.currentCtl).toBe(60)
    expect(result.form.ctlTrend).toBe('rising')
  })

  it('computes adherence completion and most-skipped sport from logs', () => {
    const activities = [
      act({ date: daysAgoIso(2), durationSec: 3600 }),
      act({ date: daysAgoIso(9), durationSec: 3600 }),
      act({ date: daysAgoIso(16), durationSec: 3600 }),
    ]
    const log = (overrides: Partial<SessionLog>): SessionLog =>
      ({
        id: Math.floor(Math.random() * 1e6),
        userId: 'u1',
        planId: 1,
        sessionKey: 'k',
        weekNumber: 1,
        sessionDate: daysAgoIso(5),
        sessionType: 'swim',
        completed: false,
        skipped: false,
        actualDurationMin: null,
        rpe: null,
        notes: null,
        payload: {},
        updatedAt: new Date(),
        ...overrides,
      }) as SessionLog
    const logs = [
      log({ completed: true, sessionType: 'bike' }),
      log({ completed: true, sessionType: 'run' }),
      log({ skipped: true, sessionType: 'swim' }),
      log({ skipped: true, sessionType: 'swim' }),
    ]
    const result = aggregate(activities, logs)!
    expect(result.adherence.completionPct).toBe(50) // 2 of 4 decided
    expect(result.adherence.mostSkippedSport).toBe('swim')
  })

  it('ignores activities outside the 12-week window', () => {
    const activities = [
      act({ date: daysAgoIso(2), durationSec: 3600 }),
      act({ date: daysAgoIso(9), durationSec: 3600 }),
      act({ date: daysAgoIso(16), durationSec: 3600 }),
      act({ date: daysAgoIso(200), durationSec: 50 * 3600 }), // way out of window
    ]
    const result = aggregate(activities)!
    // The 200-days-ago monster session must not inflate peak.
    expect(result.weekly.peakHours).toBe(1)
  })
})

describe('extensionCapMin', () => {
  function hist(longestBikeMin: number): TrainingHistorySummary {
    return {
      windowWeeks: 12,
      weeksWithData: 10,
      weekly: { avgHours: 8, medianHours: 8, peakHours: 10, avgSessions: 6, consistencyPct: 80 },
      perSport: {
        swim: { avgWeeklyHours: 1, sessionsPerWeek: 2, longestSessionMin: 40, shareOfTotalPct: 15 },
        bike: { avgWeeklyHours: 4, sessionsPerWeek: 3, longestSessionMin: longestBikeMin, shareOfTotalPct: 50 },
        run: { avgWeeklyHours: 2, sessionsPerWeek: 3, longestSessionMin: 60, shareOfTotalPct: 30 },
        strength: { avgWeeklyHours: 0, sessionsPerWeek: 0, longestSessionMin: 0, shareOfTotalPct: 5 },
      },
      intensity: null,
      form: { currentCtl: null, ctlTrend: 'unknown', last7dLoad: 0 },
      wellness: { avgSleepHours: null, avgHrv: null, avgReadiness: null, redFlags: [] },
      adherence: { completionPct: null, mostSkippedSport: null },
      recentRaces: [],
    }
  }

  it('returns the generous default when there is no history', () => {
    expect(extensionCapMin('bike', 1, null)).toBe(360)
    expect(extensionCapMin('run', 5, null)).toBe(180)
  })

  it('anchors to ~1.3x the demonstrated longest in week 1', () => {
    // longest bike = 90 → week 1 cap ≈ 117, far below the 360 default.
    expect(extensionCapMin('bike', 1, hist(90))).toBeCloseTo(117, 0)
  })

  it('grows the allowance as the plan progresses', () => {
    const wk1 = extensionCapMin('bike', 1, hist(90))
    const wk12 = extensionCapMin('bike', 12, hist(90))
    expect(wk12).toBeGreaterThan(wk1)
    // 90 * (1.3 + 0.06*11) = 90 * 1.96 = 176.4
    expect(wk12).toBeCloseTo(176.4, 0)
  })

  it('never exceeds the per-sport default cap even late in a long plan', () => {
    // A strong cyclist (longest 240) deep into a long plan still capped at 360.
    expect(extensionCapMin('bike', 40, hist(240))).toBe(360)
  })

  it('falls back to default for a sport with no history', () => {
    // strength longest = 0 → no data to constrain → default cap.
    expect(extensionCapMin('strength', 1, hist(90))).toBe(75)
  })

  it('uses the default cap for sports without per-sport history tracking', () => {
    expect(extensionCapMin('brick', 1, hist(90))).toBe(360)
  })
})
