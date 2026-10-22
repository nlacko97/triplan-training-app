import { describe, expect, it } from 'vitest'
import { bestRollingPower, refineWithExact,
  activityRecord,
  buildContext,
  computeBadges,
  ctlRecord,
  curveRecord,
  despikeCtl,
  lastQuarters,
  longestStreakIn,
  mondayOf,
  plausibleSwim,
  streaks,
  weeklyRecord,
  weeklyTotals,
  wholeActivityTime,
  type WorkoutLite,
} from '../../server/services/records/compute'
import type { PowerCurve } from '../../server/services/records/intervalsCurves'

const ctx = buildContext('2026-10-07')

function w(over: Partial<WorkoutLite>): WorkoutLite {
  return {
    id: 1, externalId: 'i1', date: '2026-10-01', sport: 'run', title: 'x', distanceM: 5000,
    movingTimeSec: 1500, durationSec: 1500, trainingLoad: 50, weightedAvgPower: null, estimatedFtp: null, ...over,
  }
}

describe('dates', () => {
  it('finds monday', () => expect(mondayOf('2026-10-07')).toBe('2026-10-05'))
  it('builds 8 quarters, current clipped to today', () => {
    const q = lastQuarters('2026-10-07')
    expect(q).toHaveLength(8)
    expect(q[7]).toMatchObject({ from: '2026-10-01', to: '2026-10-07' })
    expect(q[0]!.from).toBe('2025-01-01')
  })
})

describe('badges', () => {
  const v = (value: number, date: string) => ({ value, date, activityId: null, activityName: null })
  it('flags all-time + new this week', () => {
    expect(computeBadges(v(300, '2026-10-06'), v(300, '2026-10-06'), ctx)).toEqual(['all-time', 'new-this-week'])
  })
  it('flags recent season best that is not all-time', () => {
    expect(computeBadges(v(320, '2025-01-01'), v(300, '2026-09-20'), ctx)).toEqual(['season-best'])
  })
  it('no badges when old season best', () => {
    expect(computeBadges(v(320, '2025-01-01'), v(300, '2026-03-01'), ctx)).toEqual([])
  })
})

describe('activityRecord', () => {
  it('picks lower for times and splits season/all-time', () => {
    const rows = [
      w({ id: 1, externalId: 'e1', date: '2025-05-01', distanceM: 5000, movingTimeSec: 1300 }),
      w({ id: 2, externalId: 'e2', date: '2026-05-01', distanceM: 5010, movingTimeSec: 1400 }),
    ]
    const r = activityRecord(rows, wholeActivityTime('run', 5000), 'lower', ctx)
    expect(r.allTime?.activityId).toBe('e1')
    expect(r.season?.activityId).toBe('e2')
  })
  it('ignores activities outside the distance band', () => {
    expect(wholeActivityTime('run', 5000)(w({ distanceM: 8000 }))).toBeNull()
  })
})

describe('curveRecord', () => {
  const resp = {
    list: [
      { id: 'all', secs: [5, 60], values: [900, 400], activity_id: ['i1', 'i2'] },
      { id: 'r.2026-01-01.2026-10-07', secs: [5, 60], values: [800, 380], activity_id: ['i3', 'i4'] },
    ] as PowerCurve[],
    activities: { i3: { id: 'i3', name: 'Sprint', start_date_local: '2026-09-01T07:00:00' } },
  }
  it('reads season and all-time points and skips tombstoned efforts', () => {
    const lookup = { liveIdByExternal: new Map([['i3', 33]]), tombstoned: new Set(['i1']) }
    const r = curveRecord(resp, 5, 'higher', ctx, lookup, (x) => x < 2500)
    expect(r.season).toMatchObject({ value: 800, date: '2026-09-01', activityId: 'i3' })
    // all-time 900 is tombstoned → falls back to the best vouched window
    expect(r.allTime?.value).toBe(800)
  })
})

describe('weekly + streak + ctl', () => {
  it('sums weeks and finds the biggest', () => {
    const rows = [
      w({ date: '2026-10-05', movingTimeSec: 3600, trainingLoad: 40 }),
      w({ date: '2026-10-06', movingTimeSec: 3600, trainingLoad: 60 }),
      w({ date: '2026-09-28', movingTimeSec: 1800, trainingLoad: 10 }),
    ]
    const wk = weeklyTotals(rows)
    expect(wk).toHaveLength(2)
    expect(weeklyRecord(wk, (x) => x.seconds, ctx).allTime).toMatchObject({ value: 7200, date: '2026-10-05' })
  })
  it('detects streaks and clips to window', () => {
    const s = streaks(['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-01-10'])
    expect(longestStreakIn(s)?.value).toBe(4)
    expect(longestStreakIn(s, ctx.season)?.value).toBe(2)
  })
  it('drops one-day CTL spikes', () => {
    const pts = [{ date: 'a', ctl: 50 }, { date: 'b', ctl: 90 }, { date: 'c', ctl: 51 }]
    expect(despikeCtl(pts).map((p) => p.date)).toEqual(['a', 'c'])
    expect(ctlRecord(pts.map((p, i) => ({ date: `2026-09-0${i + 1}`, ctl: p.ctl })), ctx).allTime?.value).toBe(51)
  })
  it('swim plausibility rejects lap artefacts', () => {
    expect(plausibleSwim(100)(14)).toBe(false)
    expect(plausibleSwim(100)(90)).toBe(true)
  })
})

describe('exact power refinement', () => {
  it('computes the rolling best on a 1 Hz grid with gaps as zero', () => {
    const time = [0, 1, 2, 3, 5] // second 4 missing → 0 W
    const watts = [100, 200, 300, 400, 500]
    expect(bestRollingPower(watts, time, 2)).toBe(350)
    expect(bestRollingPower(watts, time, 3)).toBe(300)
    expect(bestRollingPower(watts, time, 10)).toBeNull()
  })
  it('credits a newer ride that rounds to the same best (248.8 vs 248.7)', () => {
    const v = (value: number, date: string) => ({ value, date, activityId: 'old', activityName: 'Gilau' })
    const curve = { allTime: v(248, '2026-07-15'), season: v(248, '2026-07-15'), progression: [] }
    const r = refineWithExact(curve, [
      { externalId: 'jul', date: '2026-07-15', name: 'Gilau', watts: 248.7 },
      { externalId: 'oct', date: '2026-10-01', name: 'Threshold', watts: 248.8 },
    ], ctx)
    expect(r.allTime).toMatchObject({ value: 249, activityId: 'oct', date: '2026-10-01' })
    expect(r.season).toMatchObject({ value: 249, activityId: 'oct' })
  })
  it('keeps the curve record when exact efforts are lower', () => {
    const curve = { allTime: { value: 300, date: '2025-01-01', activityId: 'x', activityName: null }, season: null, progression: [] }
    expect(refineWithExact(curve, [{ externalId: 'y', date: '2026-01-01', name: null, watts: 250 }], ctx).allTime?.value).toBe(300)
  })
})

describe('plausibleSwim', () => {
  it('rejects swim splits far faster than CSS', () => {
    expect(plausibleSwim(100, 131)(68)).toBe(false)
    expect(plausibleSwim(400, 131)(286)).toBe(false)
    expect(plausibleSwim(400, 131)(448)).toBe(true) // 1:52/100 m
  })
})
