import { describe, expect, it } from 'vitest'
import {
  classifyDistribution,
  sessionCategory,
  toShare,
  workoutZoneSeconds,
  type ReviewSessionInput,
} from '../../server/services/review/classify'
import {
  computeWeeklyReview,
  type ReviewInput,
  type ReviewWorkout,
} from '../../server/services/review/engine'
import { buildReflow } from '../../server/services/review/reflow'
import { describeReviewSignals, signalsFromReviews } from '../../server/services/review/signals'
import { buildContext } from '../../server/services/plan/context'

const WEEK_START = '2026-09-28' // Monday

let nextId = 1
function session(
  dow: number,
  type: string,
  title: string,
  durationMin: number,
  rpe: number | null,
  extra: Partial<ReviewSessionInput> = {},
): ReviewSessionInput {
  const id = nextId++
  const d = new Date(`${WEEK_START}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dow - 1)
  return {
    id,
    sessionKey: `s${id}`,
    weekNumber: 5,
    scheduledDate: d.toISOString().slice(0, 10),
    dayOfWeek: dow,
    type,
    title,
    durationMin,
    target: rpe === null ? {} : { rpe },
    ...extra,
  }
}

function workout(
  id: string,
  date: string,
  sport: ReviewWorkout['sport'],
  durationMin: number,
  extra: Partial<ReviewWorkout> = {},
): ReviewWorkout {
  return { id, date, sport, title: `${sport} ${id}`, durationMin, load: durationMin * 0.7, rpe: null, ...extra }
}

function baseInput(sessions: ReviewSessionInput[], over: Partial<ReviewInput> = {}): ReviewInput {
  return {
    planId: 1,
    weekNumber: 5,
    weekStartDate: WEEK_START,
    phase: 'build',
    isRaceWeek: false,
    targetMin: null,
    asOf: '2026-10-05',
    sessions,
    logs: [],
    matches: [],
    workouts: [],
    fitness: [],
    wellness: [],
    checkin: null,
    ...over,
  }
}

const match = (s: ReviewSessionInput, primary: string) => ({
  sessionKey: `${s.sessionKey}_${s.weekNumber}`,
  status: 'matched_auto' as const,
  primaryWorkoutId: primary,
  secondaryWorkoutId: null,
})

describe('classification', () => {
  it('separates key from easy sessions', () => {
    expect(sessionCategory(session(2, 'run', 'Threshold 5×5′', 60, 8))).toBe('intensity')
    expect(sessionCategory(session(3, 'run', 'Easy run', 40, 3))).toBe('easy')
    expect(sessionCategory(session(6, 'bike', 'Long ride', 180, 5))).toBe('long')
    expect(sessionCategory(session(7, 'run', 'Long run', 90, 4))).toBe('long')
    expect(sessionCategory(session(1, 'strength', 'Strength', 40, 4))).toBe('strength')
    expect(sessionCategory(session(4, 'brick', 'Bike→run brick', 90, 6))).toBe('brick')
  })

  it('folds zone times into three bands', () => {
    const power = workoutZoneSeconds({
      powerZoneTimesSec: [
        { id: 'Z1', secs: 600 },
        { id: 'Z2', secs: 1200 },
        { id: 'Z3', secs: 600 },
        { id: 'Z4', secs: 300 },
        { id: 'SS', secs: 900 },
      ],
    })
    expect(power).toMatchObject({ low: 1800, mid: 600, high: 300, source: 'power' })
    const hr7 = workoutZoneSeconds({ hrZoneTimesSec: [100, 100, 100, 100, 100, 100, 100] })
    expect(hr7).toMatchObject({ low: 200, mid: 200, high: 300, source: 'hr' })
    expect(workoutZoneSeconds({})).toBeNull()
  })

  it('classifies polarized / pyramidal / threshold', () => {
    expect(classifyDistribution(toShare(80, 5, 15), 60)).toBe('polarized')
    expect(classifyDistribution(toShare(75, 20, 5), 60)).toBe('pyramidal')
    expect(classifyDistribution(toShare(50, 30, 20), 60)).toBe('threshold')
    expect(classifyDistribution(toShare(80, 5, 15), 10)).toBe('unknown')
  })
})

describe('computeWeeklyReview', () => {
  const longRun = session(7, 'run', 'Long run', 90, 4)
  const intervals = session(2, 'run', 'Intervals 5×4′', 60, 8)
  const easyBike = session(3, 'bike', 'Easy spin', 60, 3)
  const swim = session(4, 'swim', 'Swim technique', 45, 3)
  const sessions = [intervals, easyBike, swim, longRun]

  it('reports planned vs actual, compliance and missed key sessions', () => {
    const review = computeWeeklyReview(
      baseInput(sessions, {
        workouts: [
          workout('w1', intervals.scheduledDate, 'run', 58),
          workout('w2', easyBike.scheduledDate, 'bike', 62, { rpe: 7 }),
          workout('w9', '2026-10-01', 'run', 50), // unplanned
        ],
        matches: [match(intervals, 'w1'), match(easyBike, 'w2')],
      }),
    )
    const m = review.metrics
    expect(m.complete).toBe(true) // weekEnd 10-04 < asOf 10-05
    expect(m.volume.plannedMin).toBe(255)
    expect(m.volume.actualMin).toBe(58 + 62 + 50)
    const byStatus = Object.fromEntries(m.sessions.map((s) => [s.title, s.status]))
    expect(byStatus['Intervals 5×4′']).toBe('completed')
    expect(byStatus['Swim technique']).toBe('missed')
    expect(byStatus['Long run']).toBe('missed')
    expect(m.compliance.key.missed).toBe(1)
    expect(m.compliance.easy.missed).toBe(1)
    expect(m.extras).toHaveLength(1)
    expect(m.rpe.mismatches[0]).toMatchObject({ kind: 'easy_too_hard', actualRpe: 7 })
    expect(review.findings.length).toBeGreaterThanOrEqual(3)
    expect(review.findings.length).toBeLessThanOrEqual(5)
    expect(review.findings[0]!.id).toBe('key_missed')
  })

  it('marks sessions under 60% of plan as partial and today as pending', () => {
    const today = session(1, 'run', 'Easy run', 50, 3)
    const short = session(1, 'bike', 'Tempo ride', 90, 7)
    const review = computeWeeklyReview(
      baseInput([today, short], {
        asOf: today.scheduledDate,
        workouts: [workout('a', today.scheduledDate, 'bike', 40)],
        matches: [match(short, 'a')],
      }),
    )
    const st = Object.fromEntries(review.metrics.sessions.map((s) => [s.title, s.status]))
    expect(st['Tempo ride']).toBe('partial')
    expect(st['Easy run']).toBe('pending')
    expect(review.metrics.compliance.overall.pending).toBe(1)
  })

  it('detects threshold-heavy distribution against a polarized plan', () => {
    const e1 = session(1, 'run', 'Easy run', 60, 3)
    const q = session(3, 'run', 'Intervals', 60, 8)
    const hot = { hrZoneTimesSec: [300, 300, 1200, 1200, 600, 0, 0] }
    const review = computeWeeklyReview(
      baseInput([e1, q], {
        workouts: [
          workout('a', e1.scheduledDate, 'run', 60, hot),
          workout('b', q.scheduledDate, 'run', 60, hot),
        ],
        matches: [match(e1, 'a'), match(q, 'b')],
      }),
    )
    expect(review.metrics.intensity.actualModel).toBe('threshold')
    expect(review.metrics.intensity.easyCreepSessions).toBe(1)
    expect(review.findings.map((f) => f.id)).toContain('intensity_drift')
    expect(review.findings.map((f) => f.id)).toContain('easy_creep')
  })

  it('reads fatigue from the fitness series', () => {
    const review = computeWeeklyReview(
      baseInput([easyBike], {
        fitness: [
          { date: '2026-09-27', ctl: 50, atl: 50, tsb: 0 },
          { date: '2026-10-04', ctl: 55, atl: 85, tsb: -30 },
        ],
      }),
    )
    expect(review.metrics.fatigue.status).toBe('fatigued')
    expect(review.metrics.fatigue.atlChangePct).toBe(70)
  })
})

describe('buildReflow', () => {
  function outcomesFor(sessions: ReviewSessionInput[], asOf: string, done: string[] = []) {
    return computeWeeklyReview(
      baseInput(sessions, {
        asOf,
        workouts: done.map((id, i) => workout(`d${i}`, id, 'run', 60)),
        matches: [],
      }),
    ).metrics.sessions
  }

  it('moves a missed key session onto a later easy day without stacking hard days', () => {
    const missed = session(1, 'run', 'Intervals 6×3′', 60, 8)
    const easyWed = session(3, 'run', 'Easy run', 45, 3)
    const hardThu = session(4, 'bike', 'Threshold bike', 60, 8)
    const easyFri = session(5, 'run', 'Easy run', 45, 3)
    const longSun = session(7, 'bike', 'Long ride', 180, 5)
    const outcomes = outcomesFor([missed, easyWed, hardThu, easyFri, longSun], '2026-09-30')
    const p = buildReflow({
      planId: 1, weekNumber: 5, weekStartDate: WEEK_START, asOf: '2026-09-30',
      targetMin: 480, outcomes, actualMinSoFar: 0, neighborHardDates: [],
    })!
    expect(p).not.toBeNull()
    const item = p.items[0]!
    expect(item.kind).toBe('move')
    // Wed (adjacent to Thu hard) and Fri (adjacent) are both blocked; the long ride day is key.
    // Sat has no session and is adjacent to Fri(easy)/Sun(long, not hard): allowed.
    expect(item.kind === 'move' && item.toDate).toBe('2026-10-03')
    expect(p.actions.at(-1)).toMatchObject({ type: 'move_session', newDate: '2026-10-03' })
    expect(p.remainingAfterMin).toBeLessThanOrEqual(p.capMin)
  })

  it('replaces an easy session when the week is at its minute cap', () => {
    const missed = session(1, 'run', 'Tempo run', 60, 7)
    const easyThu = session(4, 'run', 'Easy run', 60, 3)
    const outcomes = outcomesFor([missed, easyThu], '2026-09-30')
    const p = buildReflow({
      planId: 1, weekNumber: 5, weekStartDate: WEEK_START, asOf: '2026-09-30',
      targetMin: 60, outcomes, actualMinSoFar: 0, neighborHardDates: [],
    })!
    expect(p.items[0]).toMatchObject({ kind: 'move', toDate: easyThu.scheduledDate })
    expect(p.actions[0]).toMatchObject({ type: 'delete_session', sessionId: easyThu.id })
    expect(p.remainingAfterMin).toBe(60)
  })

  it('drops the session when no slot is safe', () => {
    const missed = session(1, 'run', 'Intervals', 60, 8)
    const hard = session(4, 'bike', 'Threshold bike', 60, 8)
    const outcomes = outcomesFor([missed, hard], '2026-10-03')
    const p = buildReflow({
      planId: 1, weekNumber: 5, weekStartDate: WEEK_START, asOf: '2026-10-03',
      targetMin: 120, outcomes, actualMinSoFar: 0, neighborHardDates: ['2026-10-05'],
    })!
    // Only Sunday remains and Monday next week is hard.
    expect(p.items[0]!.kind).toBe('drop')
    expect(p.actions[0]).toMatchObject({ type: 'delete_session', sessionId: missed.id })
  })

  it('returns null when nothing key was missed or the week is over', () => {
    const easy = session(1, 'run', 'Easy', 40, 3)
    expect(
      buildReflow({
        planId: 1, weekNumber: 5, weekStartDate: WEEK_START, asOf: '2026-09-30',
        targetMin: 100, outcomes: outcomesFor([easy], '2026-09-30'), actualMinSoFar: 0, neighborHardDates: [],
      }),
    ).toBeNull()
    const missed = session(1, 'run', 'Intervals', 60, 8)
    expect(
      buildReflow({
        planId: 1, weekNumber: 5, weekStartDate: WEEK_START, asOf: '2026-10-06',
        targetMin: 100, outcomes: outcomesFor([missed], '2026-10-06'), actualMinSoFar: 0, neighborHardDates: [],
      }),
    ).toBeNull()
  })
})

describe('review signals', () => {
  function weekWith(missTueSwim: boolean, creep: boolean) {
    const swim = session(2, 'swim', 'Tue swim', 45, 4)
    const run = session(7, 'run', 'Long run', 90, 4)
    const w = workout('r', run.scheduledDate, 'run', 90)
    const m = computeWeeklyReview(
      baseInput([swim, run], {
        asOf: '2026-10-05',
        workouts: missTueSwim ? [w] : [w, workout('s', swim.scheduledDate, 'swim', 45)],
        matches: missTueSwim ? [match(run, 'r')] : [match(run, 'r'), match(swim, 's')],
      }),
    ).metrics
    return { ...m, complete: true, intensity: { ...m.intensity, easyCreepSessions: creep ? 1 : 0 } }
  }

  it('returns null with too little history', () => {
    expect(signalsFromReviews([weekWith(true, false)])).toBeNull()
  })

  it('surfaces repeated skips and easy-day creep, and renders a prompt block', () => {
    const s = signalsFromReviews([weekWith(true, true), weekWith(true, true), weekWith(false, true)])!
    expect(s.weeksReviewed).toBe(3)
    expect(s.signals.some((x) => x.startsWith('skips Tue swims'))).toBe(true)
    expect(s.signals.some((x) => x.includes('easy-day intensity creep'))).toBe(true)
    const block = describeReviewSignals(s)
    expect(block).toContain('## Recent adherence & response')
    expect(describeReviewSignals(null)).toBe('')
  })

  it('injects the signals into the generator prompt only when present', () => {
    const input = {
      startDate: '2026-10-05', weeklyHoursTarget: 8, availableDays: ['Mon'], preferredLongRideDay: 'Sat',
      preferredLongRunDay: 'Sun', preferredRestDay: 'Fri', periodization: 'linear',
      races: [{ raceId: 1, priority: 'A' }],
    } as never
    const races = [{ id: 1, name: 'R', distance: '70.3', raceDate: '2027-03-01', customDistances: null, location: null }] as never
    const signals = { weeksReviewed: 3, signals: ['skips Tue swims (missed 3 of last 3)'], stats: { avgVolumeCompliancePct: 90, keyCompliancePct: 80, easyCreepWeeks: 0, thresholdWeeks: 0 } }
    const without = buildContext(input, races, {} as never, {} as never, null)
    const withSig = buildContext(input, races, {} as never, {} as never, null, signals)
    expect(without.prompt).not.toContain('adherence')
    expect(withSig.prompt).toContain('skips Tue swims')
    expect(withSig.prompt.replace(/\n## Recent adherence[\s\S]*?\n\n/, '\n')).toBe(without.prompt)
  })
})
