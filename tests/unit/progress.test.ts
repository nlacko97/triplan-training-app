import { describe, expect, it } from 'vitest'
import { buildCloud, effBand, fitGroups, groupSpecs, monthlyAtRefHr, pooledSlope, selectEffPoints, type EffActivity } from '../../shared/efficiency'
import { rangeStart, stepValueAt } from '../../shared/progress'
import { buildThresholdSeries } from '../../server/services/progress/thresholds'
import { buildAnnotations } from '../../server/services/progress/annotations'
import { buildIntensity, splitZones } from '../../server/services/progress/intensity'
import { swimWorkingPace } from '../../server/services/progress/load'

const run = (date: string, gap: number, hr: number, extra: Partial<EffActivity> = {}): EffActivity => ({
  externalId: `i${date}${gap}`,
  date,
  sport: 'run',
  title: 'Cluj-Napoca Running',
  movingTimeSec: 50 * 60,
  distanceM: 9000,
  avgHr: hr,
  maxHr: hr + 12,
  paceSecondsPerKm: gap,
  gradeAdjustedPaceSecondsPerKm: gap,
  elevationGainM: 60,
  avgPower: null,
  weightedAvgPower: null,
  decoupling: null,
  avgTempC: null,
  isRace: false,
  isTrainer: false,
  ...extra,
})

describe('efficiency cloud', () => {
  const band = effBand('run', 172, 153)
  it('builds the run band from LTHR and the Z2 top', () => {
    expect(band).toEqual({ lo: 124, hi: 153 })
  })

  it('keeps steady easy runs and drops intervals, hills, short and surging runs', () => {
    const pts = selectEffPoints(
      [
        run('2026-10-01', 360, 138),
        run('2026-10-02', 330, 141, { title: '10x1km Z4-5' }),
        run('2026-10-03', 360, 138, { maxHr: 165 }),
        run('2026-10-04', 380, 135, { elevationGainM: 320 }),
        run('2026-10-05', 370, 130, { movingTimeSec: 20 * 60 }),
        run('2026-10-06', 360, 160),
        run('2026-10-07', 365, 136, { avgTempC: 28 }),
      ],
      'run',
      band,
    )
    expect(pts.map((p) => p.date)).toEqual(['2026-10-01', '2026-10-07'])
    expect(pts[1]!.used).toBe(false)
    expect(pts[1]!.flag).toMatch(/hot/)
  })

  it('fits parallel lines and reads the shift at the same HR', () => {
    // HR = 140 − 0.4 × (pace − 360) in Jan, the same curve 20 s/km faster in Oct.
    const acts: EffActivity[] = []
    for (let i = 0; i < 6; i++) {
      const pace = 340 + i * 8
      acts.push(run(`2026-01-${String(i + 3).padStart(2, '0')}`, pace, Math.round(140 - 0.4 * (pace - 360))))
      acts.push(run(`2026-10-${String(i + 3).padStart(2, '0')}`, pace - 20, Math.round(140 - 0.4 * (pace - 360))))
    }
    const pts = selectEffPoints(acts, 'run', { lo: 100, hi: 170 })
    const { slope, source } = pooledSlope(pts, 'run')
    expect(source).toBe('fit')
    expect(slope).toBeCloseTo(-0.4, 1)
    const groups = fitGroups(pts, [
      { key: 'a', label: 'Jan 26', from: '2026-01-01', to: '2026-01-31' },
      { key: 'b', label: 'Oct 26', from: '2026-10-01', to: '2026-10-31' },
    ], slope, { hr: 140, x: 360 })
    expect(groups[1]!.xAtRefHr - groups[0]!.xAtRefHr).toBeCloseTo(-20, 0)
    const cloud = buildCloud('run', pts, { lo: 100, hi: 170 }, { from: '2026-01-01', to: '2026-10-31' })
    expect(cloud!.sentence).toMatch(/faster for the same heart rate/)
    const monthly = monthlyAtRefHr(pts, slope, 140)
    expect(monthly).toHaveLength(2)
    expect(monthly[0]!.value - monthly[1]!.value).toBeCloseTo(20, 0)
  })

  it('falls back to the default slope with too little spread', () => {
    const pts = selectEffPoints([run('2026-01-01', 360, 140), run('2026-01-02', 361, 141), run('2026-01-03', 360, 139)], 'run', band)
    expect(pooledSlope(pts, 'run').source).toBe('default')
  })

  it('groups a window into months or ≤ 5 blocks anchored on now', () => {
    expect(groupSpecs('2026-08-15', '2026-11-09').map((g) => g.label)).toEqual(['Aug 26', 'Sep 26', 'Oct 26', 'Nov 26'])
    const long = groupSpecs('2025-01-05', '2026-11-09')
    expect(long.length).toBeLessThanOrEqual(5)
    expect(long[long.length - 1]!.to).toBe('2026-11-09')
    expect(long[0]!.from).toBe('2025-01-05')
  })

  it('selects steady rides by VI and decoupling, x = normalized power', () => {
    const ride = (d: string, np: number, avg: number, hr: number, extra: Partial<EffActivity> = {}): EffActivity => ({
      ...run(d, 0, hr), sport: 'bike', title: 'Road Cycling', movingTimeSec: 90 * 60, avgPower: avg, weightedAvgPower: np, distanceM: 40000, ...extra,
    })
    const pts = selectEffPoints([ride('2026-10-01', 180, 160, 130), ride('2026-10-02', 170, 120, 125), ride('2026-10-03', 175, 165, 132, { decoupling: 16 })], 'bike', effBand('bike', 174, null))
    expect(pts.map((p) => p.x)).toEqual([180])
  })
})

describe('threshold series', () => {
  it('uses history rows, collapses repeats and appends a changed current value', () => {
    const s = buildThresholdSeries({
      history: [
        { date: '2025-02-04', values: { ftpWatts: 212 }, source: 'intervals' },
        { date: '2026-05-06', values: { ftpWatts: 212 }, source: 'intervals' },
        { date: '2026-08-03', values: { ftpWatts: 237 }, source: 'intervals' },
      ],
      stamps: [],
      current: { ftpWatts: 240, thresholdPacePerKmSeconds: null, cssSecondsPer100m: null, lthrRun: null },
      today: '2026-11-09',
    })
    expect(s.ftp.map((x) => x.value)).toEqual([212, 237, 240])
    expect(stepValueAt(s.ftp, '2026-09-01')).toBe(237)
    expect(stepValueAt(s.ftp, '2025-01-01')).toBeNull()
  })

  it('falls back to the thresholds intervals stamped on activities', () => {
    const s = buildThresholdSeries({
      history: [],
      stamps: [
        { date: '2025-08-01', sport: 'bike', ftp: 168, thresholdPaceMs: null, lthr: 176 },
        { date: '2026-02-24', sport: 'bike', ftp: 165, thresholdPaceMs: null, lthr: 176 },
        { date: '2025-08-03', sport: 'swim', ftp: null, thresholdPaceMs: 0.8333333, lthr: null },
      ],
      current: { ftpWatts: 175, thresholdPacePerKmSeconds: 315, cssSecondsPer100m: 140, lthrRun: 172, ftpTestDate: '2026-06-28' },
      today: '2026-11-09',
    })
    expect(s.ftp.map((x) => [x.date, x.value])).toEqual([['2025-08-01', 168], ['2026-02-24', 165], ['2026-06-28', 175]])
    // FTP has a test date; CSS doesn't, so intervals' stale 2:00 isn't drawn as a trend to 2:20.
    expect(s.css.map((x) => x.value)).toEqual([140])
    expect(s.runPace).toEqual([{ date: '2026-11-09', value: 315, source: 'metrics' }])
  })
})

describe('annotations', () => {
  it('collects races, tests, threshold changes, notes and phases in the window', () => {
    const a = buildAnnotations({
      from: '2026-08-01',
      to: '2026-11-09',
      races: [{ id: 1, name: 'Zell am See 70.3', date: '2026-08-30', priority: 'A' }, { id: 2, name: 'Vitoria', date: '2027-07-11', priority: 'A' }],
      activities: [{ externalId: 'i1', date: '2026-10-31', title: '5k TT', isRace: false }],
      notes: [
        { kind: 'injury', title: 'Left knee niggle', body: '', effectiveDate: '2026-10-03', expiresAt: null },
        { kind: 'calibration', title: 'GI virus, two days off', body: '', effectiveDate: '2026-10-12', expiresAt: '2026-10-14' },
        { kind: 'constraint', title: 'Ski trips 2027', body: '', effectiveDate: '2027-01-16', expiresAt: null },
        { kind: 'preference', title: 'Coaching style', body: '', effectiveDate: '2026-10-20', expiresAt: null },
      ],
      thresholds: { ftp: [{ date: '2025-02-04', value: 212, source: 'x' }, { date: '2026-08-03', value: 237, source: 'x' }], runPace: [], css: [], lthrRun: [] },
      phases: [{ start: '2026-11-02', end: '2026-11-29', phase: 'base' }, { start: '2025-01-01', end: '2025-02-01', phase: 'base' }],
    })
    expect(a.markers.map((m) => m.kind)).toEqual(['threshold', 'race', 'injury', 'illness', 'test'])
    expect(a.markers[0]!.label).toMatch(/FTP 237 W \(was 212\)/)
    expect(a.markers.find((m) => m.kind === 'illness')!.end).toBe('2026-10-14')
    expect(a.phases).toHaveLength(1)
  })
})

describe('intensity mix', () => {
  it('splits power zones for rides and HR zones for runs into three zones', () => {
    expect(splitZones({ date: '2026-11-03', sport: 'bike', movingTimeSec: 0, hrZoneTimes: null, zoneTimes: [{ id: 'Z1', secs: 600 }, { id: 'Z2', secs: 600 }, { id: 'Z3', secs: 300 }, { id: 'Z4', secs: 300 }, { id: 'Z5', secs: 60 }, { id: 'SS', secs: 400 }] })).toEqual({ low: 20, mid: 10, high: 1 })
    expect(splitZones({ date: '2026-11-03', sport: 'run', movingTimeSec: 0, zoneTimes: null, hrZoneTimes: [1200, 1200, 600, 0, 60, 0, 0] })).toEqual({ low: 40, mid: 10, high: 1 })
  })
  it('buckets weeks, skips swims and attaches the phase target', () => {
    const r = buildIntensity(
      [
        { date: '2026-11-03', sport: 'run', movingTimeSec: 3600, zoneTimes: null, hrZoneTimes: [3000, 600, 0, 0, 0, 0, 0] },
        { date: '2026-11-04', sport: 'swim', movingTimeSec: 3600, zoneTimes: null, hrZoneTimes: [3600] },
        { date: '2026-11-05', sport: 'bike', movingTimeSec: 1800, zoneTimes: null, hrZoneTimes: null },
      ],
      [{ start: '2026-11-02', end: '2026-11-29', phase: 'base' }],
      '2026-11-09',
      2,
    )
    expect(r.weeks.map((w) => w.weekStart)).toEqual(['2026-11-02', '2026-11-09'])
    expect(r.weeks[0]).toMatchObject({ low: 60, mid: 0, high: 0, unzoned: 30, phase: 'base' })
    expect(r.weeks[0]!.target!.low).toBe(0.85)
  })
})

describe('helpers', () => {
  it('rangeStart clamps to the first date', () => {
    expect(rangeStart('12w', '2026-11-09', '2025-01-05')).toBe('2026-08-17')
    expect(rangeStart('all', '2026-11-09', '2025-01-05')).toBe('2025-01-05')
    expect(rangeStart('1y', '2025-06-01', '2025-01-05')).toBe('2025-01-05')
  })
  it('swim working pace is the median of the faster half of freestyle lengths', () => {
    const lengths = [
      ...Array.from({ length: 10 }, () => ({ sec: 60, strokes: 24, stroke: 'freestyle' })),
      ...Array.from({ length: 10 }, () => ({ sec: 50, strokes: 23, stroke: 'freestyle' })),
      { sec: 80, strokes: 0, stroke: 'drill' },
      { sec: 20, strokes: 10, stroke: 'freestyle' }, // broken length
    ]
    expect(swimWorkingPace(lengths, 50)).toBe(100)
    expect(swimWorkingPace(lengths.slice(0, 5), 50)).toBeNull()
  })
})

import { buildCurveSet, monthsBetween } from '../../server/services/progress/curves'

describe('curves through time', () => {
  const ids = {
    allTime: 'all',
    season: 'r.2026-01-01.2026-11-09',
    lastSeason: 'r.2025-01-01.2025-12-31',
    months: [{ month: '2026-10', id: 'r.2026-10-01.2026-10-31' }, { month: '2026-11', id: 'r.2026-11-01.2026-11-09' }],
  }
  const raw = (id: string, values: number[], acts: string[] = values.map(() => 'i1')) => ({ id, xs: [60, 1200], values, activityIds: acts })

  it('builds lines and % of all-time best, never letting a month beat "all time"', () => {
    const set = buildCurveSet({
      sport: 'bike',
      raws: [raw('all', [380, 240]), raw(ids.season, [378, 248]), raw(ids.lastSeason, [313, 193]), raw(ids.months[0]!.id, [329, 248]), raw(ids.months[1]!.id, [276, 216])],
      xs: [60, 1200],
      ids,
      labels: { season: '2026', lastSeason: '2025' },
      live: () => true,
      plausible: () => true,
      source: 'test',
    })!
    expect(set.lines.find((l) => l.id === 'allTime')!.values).toEqual([380, 248])
    expect(set.heat.map((h) => h.pct)).toEqual([[86.6, 100], [72.6, 87.1]])
  })

  it('inverts the ratio for run times and drops tombstoned efforts', () => {
    const set = buildCurveSet({
      sport: 'run',
      raws: [{ id: 'all', xs: [1000], values: [230], activityIds: ['gone'] }, { id: ids.months[0]!.id, xs: [1000], values: [242], activityIds: ['i2'] }],
      xs: [1000],
      ids,
      labels: { season: '2026', lastSeason: '2025' },
      live: (id) => id !== 'gone',
      plausible: () => true,
      source: 'test',
    })!
    expect(set.lines.find((l) => l.id === 'allTime')!.values).toEqual([242])
    expect(set.heat[0]!.pct).toEqual([100])
  })

  it('lists months inclusively', () => {
    expect(monthsBetween('2025-11-20', '2026-02-01')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
  })
})
