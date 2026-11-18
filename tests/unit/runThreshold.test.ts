import { describe, expect, it } from 'vitest'
import {
  CS_TO_THRESHOLD,
  bestRaceEquivalent,
  fitCriticalSpeed,
  pickEffort,
  thresholdPaceFromVdot,
  vdotFromRace,
} from '../../server/services/thresholds/math'
import { estimateRunThreshold, looksMaximal, pickRunCandidate, type RunCandidate } from '../../server/services/thresholds/estimators'
import { isSuppressed } from '../../server/services/thresholds/detect'
import { staleWorse } from '../../server/services/thresholds/math'
import type { ThresholdSource } from '../../server/services/thresholds/source'
import type { WorkoutLite } from '../../server/services/thresholds/types'

// Laszlo's real 90-day run best-effort curve (Nov 2026, intervals.icu), trimmed.
// Every point up to 5000 m is a window of the Oct 31 5 km TT (21:09, max HR 188).
const CURVE: [number, number, string][] = [
  [400, 95, 'i5k'], [700, 168, 'i5k'], [900, 217, 'i5k'], [1000, 242, 'i5k'], [1500, 369, 'i5k'],
  [2000, 495, 'i5k'], [2800, 696, 'i5k'], [3000, 748, 'i5k'], [3600, 906, 'i5k'], [4000, 1010, 'i5k'],
  [4400, 1115, 'i5k'], [4800, 1220, 'i5k'], [5000, 1269, 'i5k'],
  [5200, 1460, 'iLong'], [7000, 2040, 'iLong'], [10000, 3020, 'iTrack'], [15000, 5330, 'iEasy'],
]

const workout = (externalId: string, over: Partial<WorkoutLite> = {}): WorkoutLite => ({
  externalId,
  workoutDate: '2026-10-31',
  sportType: 'run',
  rawType: 'Run',
  title: 'Cluj-Napoca Track Running',
  durationSec: 3035,
  avgHr: 156,
  maxHr: 188,
  estimatedFtp: null,
  isTrainer: null,
  isRace: false,
  poolLength: null,
  ...over,
})

function source(curve: [number, number, string][]): ThresholdSource {
  return {
    kind: 'intervals',
    powerCurve: async () => null,
    paceCurve: async () => ({
      distanceM: curve.map((c) => c[0]),
      timeSec: curve.map((c) => c[1]),
      activityIds: curve.map((c) => c[2]),
      startIndex: null,
      endIndex: null,
    }),
    intervals: async () => [],
    hrStreams: async () => null,
  }
}

describe('VDOT', () => {
  it('matches the online calculators: 5 km in 21:10 is VDOT 46.6', () => {
    expect(vdotFromRace(5000, 1270)!).toBeCloseTo(46.6, 1)
  })
  it('turns VDOT into Daniels T pace (about one-hour pace)', () => {
    expect(thresholdPaceFromVdot(46.6)!).toBeGreaterThan(267)
    expect(thresholdPaceFromVdot(46.6)!).toBeLessThan(273) // 4:30 ± 3 s
    // Daniels' tables: VDOT 50 → T about 4:15/km, VDOT 40 → about 5:06/km
    expect(Math.abs(thresholdPaceFromVdot(50)! - 255)).toBeLessThan(4)
    expect(Math.abs(thresholdPaceFromVdot(40)! - 306)).toBeLessThan(5)
  })
  it('rejects nonsense', () => {
    expect(vdotFromRace(0, 100)).toBeNull()
    expect(thresholdPaceFromVdot(0)).toBeNull()
  })
})

describe('bestRaceEquivalent', () => {
  it('finds the race inside a best-effort curve: sub-windows score lower', () => {
    const best = bestRaceEquivalent(CURVE.map((c) => c[0]), CURVE.map((c) => c[1]))!
    expect(best.distanceM).toBe(5000)
    expect(best.vdot).toBeCloseTo(46.65, 1)
  })
  it('ignores efforts under 3 km or 10 minutes', () => {
    expect(bestRaceEquivalent([1000, 2800], [200, 600])).toBeNull()
  })
})

describe('critical speed from nested windows (the 4:12 bug)', () => {
  it('two windows of one 5 km give a near-zero D′ and race pace as "CS"', () => {
    const fit = fitCriticalSpeed({ distanceM: 900, timeSec: 217 }, { distanceM: 2800, timeSec: 696 })!
    expect(Math.round(fit.csPaceSecPerKm)).toBe(252) // 4:12
    expect(fit.dPrimeM).toBeLessThan(60)
  })
  it('pickEffort can skip points from the same activity', () => {
    const d = CURVE.map((c) => c[0])
    const t = CURVE.map((c) => c[1])
    const short = pickEffort(d, t, 210, 120, 330)!
    expect(pickEffort(d, t, 720, 540, 1080, (i) => CURVE[i]![2] === CURVE[short.index]![2])).toBeNull()
  })
})

describe('looksMaximal', () => {
  it('accepts a race flag, a test title or max HR ≥ 95% of max', () => {
    expect(looksMaximal(workout('a', { isRace: true, maxHr: 150 }), 192)).toMatch(/race/)
    expect(looksMaximal(workout('a', { title: '5k TT', maxHr: 150 }), 192)).toMatch(/titled/)
    expect(looksMaximal(workout('a'), 192)).toMatch(/188/)
    expect(looksMaximal(workout('a', { maxHr: 170 }), 192)).toBeNull()
    expect(looksMaximal(undefined, 192)).toBeNull()
  })
})

describe('pickRunCandidate', () => {
  const c = (kind: RunCandidate['kind'], value: number, date: string, confidence: RunCandidate['confidence'] = 'medium'): RunCandidate => ({
    kind, value, date, confidence, method: kind, summary: kind,
  })
  it('an all-out race beats faster but older or similar lower bounds', () => {
    const race = c('race', 270, '2026-10-31', 'high')
    const r = pickRunCandidate([race, c('reps', 268, '2026-11-14'), c('cs', 260, '2026-10-20')], true)!
    expect(r.chosen).toBe(race)
    expect(r.confidence).toBe('high')
  })
  it('a newer, clearly faster session overrides the race at medium confidence', () => {
    const reps = c('reps', 262, '2026-11-14')
    const r = pickRunCandidate([c('race', 270, '2026-10-31', 'high'), reps], true)!
    expect(r.chosen).toBe(reps)
    expect(r.confidence).toBe('medium')
  })
  it('without an all-out race the fastest lower bound wins', () => {
    const cs = c('cs', 265, '2026-11-01')
    expect(pickRunCandidate([c('race', 280, '2026-10-31', 'low'), cs], false)!.chosen).toBe(cs)
    expect(pickRunCandidate([], false)).toBeNull()
  })
})

describe('estimateRunThreshold on the Oct 31 5 km', () => {
  it('gives 4:30 from VDOT, not 4:12 from a nested CS fit', async () => {
    const est = (await estimateRunThreshold({
      source: source(CURVE),
      workouts: [workout('i5k'), workout('iLong', { workoutDate: '2026-11-08', maxHr: 165 })],
      stored: { maxHr: 192, thresholdPacePerKmSeconds: 270 },
      today: '2026-11-18',
    }))!
    expect(est.value).toBeGreaterThanOrEqual(268)
    expect(est.value).toBeLessThanOrEqual(272)
    expect(est.confidence).toBe('high')
    expect(est.evidence.lowerBound).toBe(false)
    expect(est.evidence.method).toMatch(/VDOT/)
    expect(est.evidence.flags.join(' ')).toMatch(/same run/)
  })
  it('without a maximal effort the race estimate is a low-confidence lower bound', async () => {
    const est = (await estimateRunThreshold({
      source: source(CURVE),
      workouts: [workout('i5k', { maxHr: 170 })],
      stored: { maxHr: 192 },
      today: '2026-11-18',
    }))!
    expect(est.confidence).toBe('low')
    expect(est.evidence.lowerBound).toBe(true)
  })
  it('fits CS from two separate runs and converts it to one-hour pace', async () => {
    // CS 4.0 m/s (4:10/km), D' 150 m: an 800 m and a 2.8 km run on different days (under 3 km, so no race equivalent).
    const t800 = (800 - 150) / 4
    const t3k = (2800 - 150) / 4
    const est = (await estimateRunThreshold({
      source: source([[800, t800, 'iA'], [2800, t3k, 'iB']]),
      workouts: [workout('iA', { workoutDate: '2026-11-10' }), workout('iB', { workoutDate: '2026-11-12' })],
      stored: {},
      today: '2026-11-18',
    }))!
    expect(est.value).toBe(Math.round(250 * CS_TO_THRESHOLD))
    expect(est.evidence.method).toMatch(/critical speed/)
  })
})

describe('isSuppressed', () => {
  const est = { metric: 'run_threshold_pace' as const, proposedValue: 252, currentValue: 270 }
  it('stays silent after a rejection of about the same value', () => {
    expect(isSuppressed(est, [{ metric: 'run_threshold_pace', status: 'rejected', proposedValue: 254 }])).toBe(true)
  })
  it('treats accepting and then changing it by hand as a no', () => {
    expect(isSuppressed(est, [{ metric: 'run_threshold_pace', status: 'accepted', proposedValue: 252 }])).toBe(true)
  })
  it('re-proposes when the accepted value is still stored, or the new value differs', () => {
    expect(isSuppressed({ ...est, currentValue: 252 }, [{ metric: 'run_threshold_pace', status: 'accepted', proposedValue: 252 }])).toBe(false)
    expect(isSuppressed({ ...est, proposedValue: 240 }, [{ metric: 'run_threshold_pace', status: 'rejected', proposedValue: 252 }])).toBe(false)
    expect(isSuppressed(est, [{ metric: 'ftp', status: 'rejected', proposedValue: 252 }])).toBe(false)
  })
})

describe('staleWorse', () => {
  it('a slower pace from evidence the stored value already saw is not proposed', () => {
    // Emma: 4:40 set from the Sep 17 test; VDOT of that same 3 km says 4:47.
    expect(staleWorse('run_threshold_pace', 280, 287, '2026-09-17', '2026-09-17')).toBe(true)
  })
  it('newer evidence, or an improvement, still is', () => {
    expect(staleWorse('run_threshold_pace', 280, 287, '2026-11-20', '2026-09-17')).toBe(false)
    expect(staleWorse('run_threshold_pace', 280, 272, '2026-09-01', '2026-09-17')).toBe(false)
    expect(staleWorse('run_threshold_pace', 280, 287, null, '2026-09-17')).toBe(false)
  })
})
