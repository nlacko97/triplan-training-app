import { describe, it, expect } from 'vitest'
import athlete from './fixtures/intervals-athlete.json'
import { parseWorkout } from '~~/shared/workout/parse'
import { resolveWorkout, sportSettingsFromIntervals } from '~~/shared/workout/resolve'
import { alignWorkout, judge, mergeLaps, type ActualLap } from '~~/shared/workout/align'

const run = sportSettingsFromIntervals(athlete.run as Record<string, unknown>, athlete.icu_resting_hr)
const bike = sportSettingsFromIntervals(athlete.ride as Record<string, unknown>, athlete.icu_resting_hr)

function plan(text: string, sport: 'run' | 'bike' = 'bike') {
  return resolveWorkout(parseWorkout(text, { sport }).doc, sport, sport === 'run' ? run : bike).timeline
}

let t = 0
function lap(i: number, sec: number, o: Partial<ActualLap> = {}): ActualLap {
  const start = t
  t += sec
  return { indexes: [i], start, end: t, elapsedSec: sec, movingSec: sec, distanceM: null, avgSpeed: null, avgPower: null, avgHr: null, ...o }
}
const reset = () => {
  t = 0
}

describe('workout alignment', () => {
  it('matches 1:1 and judges power against the band', () => {
    reset()
    const tl = plan('- 10m 50%\n- 5m 100%\n- 5m 50%')
    expect(tl).toHaveLength(3)
    const ftp = bike.ftp!
    const laps = [
      lap(0, 600, { avgPower: ftp * 0.5 }),
      lap(1, 300, { avgPower: ftp * 1.1 }), // too hard
      lap(2, 300, { avgPower: ftp * 0.5 }),
    ]
    const r = alignWorkout(tl, laps)
    expect(r.quality).toBe('exact')
    expect(r.pairs.map((p) => p.verdict)).toEqual(['hit', 'over', 'hit'])
    expect(r.summary.hit).toBe(2)
    expect(r.summary.over).toBe(1)
    expect(r.summary.compliance!).toBeGreaterThan(0.5)
    expect(r.summary.compliance!).toBeLessThan(1)
  })

  it('expands repeats and handles an extra manual lap (a step split in two)', () => {
    reset()
    const tl = plan('- 5m 60%\n\nRepeat 2x\n- 4m 100%\n- 2m 50%')
    expect(tl).toHaveLength(5)
    const ftp = bike.ftp!
    const laps = [
      lap(0, 300, { avgPower: ftp * 0.6 }),
      lap(1, 120, { avgPower: ftp }), // rep 1 pressed early...
      lap(2, 120, { avgPower: ftp }), // ...two laps cover 4m
      lap(3, 120, { avgPower: ftp * 0.5 }),
      lap(4, 240, { avgPower: ftp }),
      lap(5, 120, { avgPower: ftp * 0.5 }),
    ]
    const r = alignWorkout(tl, laps)
    expect(r.quality).toBe('adjusted')
    expect(r.summary.merged).toBe(1)
    expect(r.pairs.filter((p) => p.kind === 'matched')).toHaveLength(5)
    expect(r.pairs[1]!.lap!.indexes).toEqual([1, 2])
    expect(r.pairs.every((p) => p.verdict === 'hit')).toBe(true)
  })

  it('reports a skipped step and a trailing extra lap', () => {
    reset()
    const tl = plan('- 10m 60%\n- 20m 90%\n- 10m 50%')
    const ftp = bike.ftp!
    const laps = [
      lap(0, 600, { avgPower: ftp * 0.6 }),
      // the 20 min step was skipped
      lap(1, 600, { avgPower: ftp * 0.5 }),
      lap(2, 8, { avgPower: 0 }),
    ]
    const r = alignWorkout(tl, laps)
    expect(r.pairs.map((p) => p.kind)).toEqual(['matched', 'skipped', 'matched', 'extra'])
    expect(r.summary.skipped).toBe(1)
    expect(r.summary.extra).toBe(1)
    // The skipped 20 min of 40 counts as zero.
    expect(r.summary.compliance!).toBeLessThan(0.6)
  })

  it('flags a single-lap activity as not step-by-step', () => {
    reset()
    const tl = plan('- 10m 60%\n- 20m 90%\n- 10m 50%')
    const r = alignWorkout(tl, [lap(0, 2400, { avgPower: 180 })])
    expect(r.quality).toBe('poor')
    expect(r.notes[0]).toMatch(/one lap/i)
  })

  it('judges run pace in speed space (faster than target = over)', () => {
    reset()
    const tl = plan('- 10m 100% Pace', 'run')
    const thr = run.thresholdPace!
    expect(tl[0]!.target?.kind).toBe('pace')
    const fast = lap(0, 600, { avgSpeed: thr * 1.1 })
    const slow = lap(0, 600, { avgSpeed: thr * 0.9 })
    const ok = lap(0, 600, { avgSpeed: thr })
    expect(judge(tl[0]!, fast).verdict).toBe('over')
    expect(judge(tl[0]!, slow).verdict).toBe('under')
    expect(judge(tl[0]!, ok).verdict).toBe('hit')
    expect(judge(tl[0]!, fast).deviationPct!).toBeGreaterThan(0)
  })

  it('does not judge steps without a target', () => {
    reset()
    const tl = plan('- 10m')
    const r = alignWorkout(tl, [lap(0, 600, { avgPower: 150 })])
    expect(r.pairs[0]!.verdict).toBe('none')
    expect(r.summary.compliance).toBeNull()
  })

  it('joins three km auto-laps into one distance step', () => {
    reset()
    const tl = plan('- 3km 100% Pace\n- 5m 100% Pace', 'run')
    const thr = run.thresholdPace!
    const laps = [
      lap(0, 300, { avgSpeed: thr, distanceM: 1000 }),
      lap(1, 300, { avgSpeed: thr, distanceM: 1000 }),
      lap(2, 300, { avgSpeed: thr, distanceM: 1000 }),
      lap(3, 300, { avgSpeed: thr }),
    ]
    const r = alignWorkout(tl, laps)
    expect(r.pairs[0]!.lap!.indexes).toEqual([0, 1, 2])
    expect(r.summary.extra).toBe(0)
  })

  it('keeps equal-length on/off reps in phase when a recovery folds into the rest lap', () => {
    reset()
    // Detected intervals fold each set's last 30″ recovery into the 5′ rest lap.
    // With 30/30s every lap has the same length, so length alone shifts the
    // whole set by one step (hard laps judged against easy targets).
    const tl = plan('- 10m 60%\n\nSet 1 6x\n- 30s 120%\n- 30s 55%\n\n- 5m 55%\n\nSet 2 6x\n- 30s 120%\n- 30s 55%\n\n- 5m 50%')
    expect(tl).toHaveLength(27)
    const ftp = bike.ftp!
    const laps = [lap(0, 600, { avgPower: ftp * 0.6 })]
    for (let set = 0; set < 2; set++) {
      for (let k = 0; k < 6; k++) {
        laps.push(lap(laps.length, 30, { avgPower: ftp * 1.2 }))
        if (k < 5) laps.push(lap(laps.length, 30, { avgPower: ftp * 0.55 }))
      }
      laps.push(lap(laps.length, 330, { avgPower: ftp * (set === 0 ? 0.55 : 0.5) }))
    }
    const r = alignWorkout(tl, laps)
    const hard = r.pairs.filter((p) => p.kind === 'matched' && p.step!.target!.lo > ftp)
    expect(hard).toHaveLength(12)
    expect(hard.every((p) => p.verdict === 'hit')).toBe(true)
    expect(r.summary.hit).toBe(r.summary.targeted - r.summary.skipped)
  })

  it('merges laps with time-weighted averages', () => {
    reset()
    const a = lap(0, 100, { avgPower: 200, distanceM: 1000 })
    const b = lap(1, 300, { avgPower: 100, distanceM: 2000 })
    const m = mergeLaps(a, b)
    expect(m.avgPower).toBeCloseTo(125)
    expect(m.distanceM).toBe(3000)
  })

  it('shows heart rate on short steps as a guide, not a score', () => {
    reset()
    const tl = plan('- 15m Z1-Z2 HR\n\n5x\n- 1km 4:30-4:35/km Pace\n- 400mtr Z1 HR', 'run')
    expect(tl).toHaveLength(11)
    const laps = [lap(0, 900, { avgHr: 135, avgSpeed: 2.9 })]
    for (let k = 0; k < 5; k++) {
      laps.push(lap(laps.length, 262, { avgHr: 160, avgSpeed: 1000 / 262 }))
      laps.push(lap(laps.length, 140, { avgHr: 150, avgSpeed: 400 / 140 }))
    }
    const r = alignWorkout(tl, laps)
    const jogs = r.pairs.filter((p) => p.step?.text === undefined && p.stepIndex !== 0 && p.step?.target?.kind === 'hr')
    expect(jogs).toHaveLength(5)
    for (const j of jogs) {
      expect(j.verdict).toBe('none')
      expect(j.actual).toBe(150)
    }
    // Warm-up (15 min, scored on HR) + 5 reps (pace, a bit faster than the band).
    expect(r.summary.targeted).toBe(6)
    expect(r.summary.hit).toBe(1)
    expect(r.summary.over).toBe(5)
  })

  it('a Z1–Z2 pace recovery has no floor: walking it is on target, running it fast is not', () => {
    reset()
    const tl = plan('3x\n- 1km 4:30-4:35/km Pace\n- 400mtr Z1-Z2 Pace', 'run')
    const jog = tl[1]!
    expect(jog.target?.kind).toBe('pace')
    expect(jog.target?.lo).toBe(0)
    const walk = lap(1, 300, { avgSpeed: 1.4 })
    const fast = lap(2, 100, { avgSpeed: jog.target!.hi * 1.2 })
    expect(judge(jog, walk).verdict).toBe('hit')
    expect(judge(jog, fast).verdict).toBe('over')
  })
})
