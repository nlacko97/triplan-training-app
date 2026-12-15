import { describe, it, expect } from 'vitest'
import { z } from 'zod/v4'
import athlete from './fixtures/intervals-athlete.json'
import { sportSettingsFromIntervals } from '~~/shared/workout/resolve'
import { parseWorkout } from '~~/shared/workout/parse'
import { serializeWorkout } from '~~/shared/workout/serialize'
import { BLANK_STEP, docToSpec, specToDoc, workoutSpecSchema, type SpecStep, type SpecTargetUnit, type WorkoutSpec } from '~~/shared/workout/spec'
import { checkWorkout, type CheckContext } from '~~/shared/workout/check'
import type { WorkoutSport } from '~~/shared/workout/types'

const settings = {
  bike: sportSettingsFromIntervals(athlete.ride as Record<string, unknown>, athlete.icu_resting_hr),
  run: sportSettingsFromIntervals(athlete.run as Record<string, unknown>, athlete.icu_resting_hr),
  swim: sportSettingsFromIntervals(athlete.swim as Record<string, unknown>, athlete.icu_resting_hr),
}
const ctx = (sport: WorkoutSport, extra: Partial<CheckContext> = {}): CheckContext => ({ sport, settings: settings[sport], ...extra })
const step = (s: Partial<SpecStep>): SpecStep => ({ ...BLANK_STEP, ...s })
const main = (s: Partial<SpecStep>) => ({ kind: 'step' as const, ...step(s) })

const thresholdRun: WorkoutSpec = {
  warmup: [step({ cue: 'Easy', seconds: 900, target: { unit: 'hr_zone', low: 1, high: 2 } })],
  main: [
    {
      kind: 'repeat',
      label: 'Main set',
      reps: 5,
      steps: [
        step({ cue: 'Hard', seconds: 360, target: { unit: 'pct_threshold_pace', low: 98, high: 102 } }),
        step({ cue: 'Jog', seconds: 120, target: null }),
      ],
    },
  ],
  cooldown: [step({ cue: 'Easy', seconds: 600, target: { unit: 'hr_zone', low: 1, high: 2 } })],
}

describe('workout spec', () => {
  it('is a strict-mode schema (every key required, no extra keys)', () => {
    const js = z.toJSONSchema(workoutSpecSchema) as Record<string, unknown>
    const objects: Array<Record<string, unknown>> = []
    const walk = (n: unknown) => {
      if (!n || typeof n !== 'object') return
      const o = n as Record<string, unknown>
      if (o.type === 'object') objects.push(o)
      Object.values(o).forEach(walk)
    }
    walk(js)
    expect(objects.length).toBeGreaterThan(4)
    for (const o of objects) {
      expect(o.additionalProperties).toBe(false)
      expect([...(o.required as string[])].sort()).toEqual(Object.keys(o.properties as object).sort())
    }
  })

  it('round-trips spec → text → spec', () => {
    const text = serializeWorkout(specToDoc(thresholdRun, 'run'), { sport: 'run' })
    expect(text).toBe(
      'Warmup\n- Easy 15m Z1-Z2 HR\n\nMain set 5x\n- Hard 6m 98-102% Pace\n- Jog 2m\n\nCooldown\n- Easy 10m Z1-Z2 HR',
    )
    const back = docToSpec(parseWorkout(text, { sport: 'run' }).doc, 'run')
    expect(back.lost).toEqual([])
    expect(back.spec).toEqual(thresholdRun)
  })

  it('reports what it cannot hold when reading an existing workout', () => {
    const doc = parseWorkout('- 5m 75% 70% HR\n- 5m 110% MMP 20m\n- 5m freeride', { sport: 'bike' }).doc
    const { lost } = docToSpec(doc, 'bike')
    expect(lost.join(' | ')).toMatch(/second target \(hr\).*%mmp.*freeride/)
  })
})

describe('checkWorkout', () => {
  it('passes a good run session through unchanged', () => {
    const r = checkWorkout(thresholdRun, ctx('run', { targetSeconds: 65 * 60, intent: 'hard' }))
    expect(r.problems).toEqual([])
    expect(r.fixes).toEqual([])
    expect(r.ok).toBe(true)
    expect(r.spec).toEqual(thresholdRun)
    expect(r.summary.hardSeconds).toBe(30 * 60)
    expect(r.summary.load).toBeGreaterThan(0)
  })

  it('fixes swim mistakes: HR target, odd distances, pace zones without zones', () => {
    const spec: WorkoutSpec = {
      warmup: [step({ metres: 310, target: { unit: 'hr_zone', low: 2, high: null } })],
      main: [{ kind: 'repeat', label: '8x', reps: 8, steps: [step({ metres: 100, target: { unit: 'pace_zone', low: 4, high: null } }), step({ seconds: 20 })] }],
      cooldown: [step({ metres: 200, target: { unit: 'pace', low: 130, high: 120 } })],
    }
    const r = checkWorkout(spec, ctx('swim'))
    expect(r.problems).toEqual([])
    expect(r.fixes.map((f) => f.message).join(' | ')).toMatch(/310 m to 300 m.*HR target.*Z4 as 94.3–100% threshold pace.*as rest/)
    // Only intensity=rest makes a Garmin rest step; `- 20s` would be 20 s of swimming.
    expect(r.text).toBe('Warmup\n- 300mtr\n\n8x\n- 100mtr 94.3-100% Pace\n- 20s intensity=rest\n\nCooldown\n- 200mtr 2:00-2:10/100m Pace')
  })

  it('leaves coaching decisions as problems', () => {
    const r = checkWorkout(
      { warmup: [], main: [main({ seconds: 1800, target: { unit: 'pct_ftp', low: 70, high: 80 } })], cooldown: [] },
      ctx('run'),
    )
    expect(r.ok).toBe(false)
    expect(r.problems[0]!.message).toMatch(/% FTP targets don't work for a run/)
  })

  it('needs the athlete setting a % target refers to', () => {
    const r = checkWorkout(
      { warmup: [], main: [main({ metres: 1000, target: { unit: 'pct_threshold_pace', low: 85, high: 90 } })], cooldown: [] },
      { sport: 'swim', settings: {} },
    )
    expect(r.problems.map((p) => p.message).join()).toMatch(/No threshold pace/)
  })

  it('stretches steady steps to fit the session length', () => {
    const r = checkWorkout(
      { warmup: [], main: [main({ seconds: 50 * 60, target: { unit: 'pct_ftp', low: 60, high: 70 } })], cooldown: [] },
      ctx('bike', { targetSeconds: 90 * 60, intent: 'easy' }),
    )
    expect(r.ok).toBe(true)
    expect(r.spec.main[0]).toMatchObject({ seconds: 90 * 60 })
    expect(r.fixes[0]!.message).toMatch(/fit 90 min \(was 50 min\)/)
  })

  it('changes the rep count when there is nothing steady to stretch', () => {
    const spec: WorkoutSpec = {
      warmup: [step({ seconds: 600, lap_button: true, target: { unit: 'pct_ftp', low: 50, high: 65 } })],
      main: [{ kind: 'repeat', label: null, reps: 3, steps: [step({ seconds: 600, target: { unit: 'pct_ftp', low: 70, high: 75 } }), step({ seconds: 300, target: { unit: 'pct_ftp', low: 50, high: null } })] }],
      cooldown: [step({ seconds: 300, lap_button: true, target: { unit: 'pct_ftp', low: 50, high: null } })],
    }
    const r = checkWorkout(spec, ctx('bike', { targetSeconds: 75 * 60 }))
    expect(r.spec.main[0]).toMatchObject({ kind: 'repeat', reps: 4 })
    expect(r.ok).toBe(true)
  })

  it('changes aerobic reps by at most 50 %, never a hard set, and reports the rest', () => {
    const set = (low: number, high: number): WorkoutSpec => ({
      warmup: [],
      main: [{ kind: 'repeat', label: null, reps: 4, steps: [step({ seconds: 180, target: { unit: 'pct_ftp', low, high } }), step({ seconds: 180, target: { unit: 'pct_ftp', low: 50, high: null } })] }],
      cooldown: [],
    })
    const aerobic = checkWorkout(set(65, 70), ctx('bike', { targetSeconds: 120 * 60 }))
    expect(aerobic.spec.main[0]).toMatchObject({ reps: 6 })
    expect(aerobic.problems.map((p) => p.message).join()).toMatch(/but the session is 120 min/)
    const vo2 = checkWorkout(set(110, 120), ctx('bike', { targetSeconds: 45 * 60 }))
    expect(vo2.spec.main[0]).toMatchObject({ reps: 4 })
    expect(vo2.fixes.map((f) => f.message).join()).toMatch(/warmup\/cooldown to fit 45 min/)
  })

  it('keeps the rep count of a tempo set and stretches the warmup/cooldown instead', () => {
    // Dec 15 2026: "Bike quality: 3×8 min tempo" in 90 min came out as 4×8 because tempo isn't "hard".
    const spec: WorkoutSpec = {
      warmup: [step({ cue: 'Easy', seconds: 600, target: { unit: 'pct_ftp', low: 45, high: 60 } }), step({ cue: 'Build', seconds: 720, ramp: true, target: { unit: 'pct_ftp', low: 60, high: 75 } })],
      main: [{ kind: 'repeat', label: 'Tempo set', reps: 3, steps: [step({ cue: 'Tempo', seconds: 480, target: { unit: 'pct_ftp', low: 80, high: 88 } }), step({ cue: 'Easy', seconds: 180, target: { unit: 'pct_ftp', low: 45, high: 55 } })] }],
      cooldown: [step({ cue: 'Easy', seconds: 600, target: { unit: 'pct_ftp', low: 45, high: 55 } })],
    }
    const r = checkWorkout(spec, ctx('bike', { targetSeconds: 90 * 60, intent: 'moderate' }))
    expect(r.spec.main[0]).toMatchObject({ kind: 'repeat', reps: 3 })
    expect(r.fixes.map((f) => f.message).join()).toMatch(/warmup\/cooldown to fit 90 min/)
  })

  it('adds a warmup and cooldown to a quality session that has none', () => {
    const r = checkWorkout(
      { warmup: [], main: [{ kind: 'repeat', label: null, reps: 6, steps: [step({ metres: 800, target: { unit: 'pace', low: 225, high: 230 } }), step({ seconds: 90 })] }], cooldown: [] },
      ctx('run'),
    )
    expect(r.ok).toBe(true)
    expect(r.text.startsWith('Warmup\n- Warm up 10m Z1-Z2 HR')).toBe(true)
    expect(r.text.endsWith('Cooldown\n- Cool down 5m Z1-Z2 HR')).toBe(true)
  })

  it('flags a hard set in a session planned as easy, and a hard session with nothing hard', () => {
    const easy = checkWorkout(thresholdRun, ctx('run', { intent: 'easy' }))
    expect(easy.problems.map((p) => p.message).join()).toMatch(/Planned as easy but has 30 min/)
    const hard = checkWorkout(
      { warmup: [], main: [main({ seconds: 3600, target: { unit: 'hr_zone', low: 2, high: null } })], cooldown: [] },
      ctx('run', { intent: 'hard' }),
    )
    expect(hard.problems.map((p) => p.message).join()).toMatch(/nothing reaches threshold/)
  })

  it('turns schema errors into problems instead of throwing', () => {
    const r = checkWorkout({ warmup: [], main: [{ kind: 'step', seconds: 60 }], cooldown: [] }, ctx('run'))
    expect(r.ok).toBe(false)
    expect(r.problems.length).toBeGreaterThan(0)
  })
})

describe('checkWorkout never writes text intervals would misread', () => {
  // Deterministic pseudo-random specs, including bad values, across all sports.
  let seed = 7
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!
  const UNITS: SpecTargetUnit[] = ['pct_ftp', 'watts', 'power_zone', 'pct_lthr', 'pct_max_hr', 'hr_zone', 'pct_threshold_pace', 'pace', 'pace_zone']
  const randStep = (): SpecStep =>
    step({
      cue: rnd() < 0.5 ? pick(['Hard', 'Easy 400s', 'Z2 steady', 'Kick 4x', 'press lap now', '#1', '- dash', 'Warmup']) : null,
      seconds: rnd() < 0.5 ? Math.round(rnd() * 3000) - 100 : null,
      metres: rnd() < 0.5 ? Math.round(rnd() * 3000) : null,
      target: rnd() < 0.8 ? { unit: pick(UNITS), low: Math.round(rnd() * 400) - 50, high: rnd() < 0.5 ? Math.round(rnd() * 400) : null } : null,
      cadence_rpm: rnd() < 0.2 ? { low: Math.round(rnd() * 150), high: null } : null,
      ramp: rnd() < 0.2,
      max_effort: rnd() < 0.1,
      lap_button: rnd() < 0.1,
      rest: rnd() < 0.15,
    })

  for (let i = 0; i < 150; i++) {
    const sport = pick(['run', 'bike', 'swim'] as const)
    const spec: WorkoutSpec = {
      warmup: Array.from({ length: Math.floor(rnd() * 3) }, randStep),
      main: Array.from({ length: 1 + Math.floor(rnd() * 4) }, () =>
        rnd() < 0.5
          ? { kind: 'repeat' as const, label: pick([null, 'Main set', '3x hard', 'Set 2']), reps: Math.floor(rnd() * 12), steps: Array.from({ length: Math.floor(rnd() * 3) }, randStep) }
          : { kind: 'step' as const, ...randStep() },
      ),
      cooldown: Array.from({ length: Math.floor(rnd() * 2) }, randStep),
    }
    const targetSeconds = rnd() < 0.5 ? 1800 + Math.round(rnd() * 5400) : null
    it(`random ${sport} spec #${i}`, () => {
      const r = checkWorkout(spec, ctx(sport, { targetSeconds }))
      const parsed = parseWorkout(r.text, { sport })
      expect(parsed.diagnostics.filter((d) => d.severity !== 'info'), r.text).toEqual([])
      // Only a spec with no problems is guaranteed to round-trip exactly.
      if (r.ok) expect(docToSpec(parsed.doc, sport).spec, r.text).toEqual(r.spec)
    })
  }
})

describe('intensity is judged on the athlete\'s own thresholds', () => {
  // intervals.icu still has a 2:00/100 swim threshold; the app's CSS is 1:53.
  const stale = { ...settings.swim, thresholdPace: 100 / 120 }
  const aerobic: WorkoutSpec = {
    warmup: [step({ cue: 'Easy', metres: 400 })],
    main: [
      {
        kind: 'repeat',
        label: 'Aerobic 600s',
        reps: 3,
        steps: [step({ metres: 600, target: { unit: 'pace', low: 124, high: 128 } }), step({ seconds: 50, rest: true })],
      },
    ],
    cooldown: [step({ cue: 'Easy', metres: 400 })],
  }

  it('a 2:04–2:08 swim is threshold work against a stale 2:00 threshold', () => {
    const r = checkWorkout(aerobic, { sport: 'swim', settings: stale, intent: 'moderate' })
    expect(r.summary.hardSeconds).toBeGreaterThan(0)
  })

  it('the same swim is aerobic against a 1:53 CSS, and the device text is unchanged', () => {
    const base = checkWorkout(aerobic, { sport: 'swim', settings: stale, intent: 'moderate' })
    const r = checkWorkout(aerobic, { sport: 'swim', settings: stale, measure: { thresholdPace: 100 / 113 }, intent: 'moderate' })
    expect(r.summary.hardSeconds).toBe(0)
    expect(r.problems).toEqual([])
    expect(r.text).toBe(base.text)
    expect(r.summary.seconds).toBe(base.summary.seconds)
  })
})

describe('heart rate stays off short steps', () => {
  const track = (jog: SpecStep, rep: SpecStep = step({ cue: 'Rep', metres: 1000, target: { unit: 'pace', low: 270, high: 275 } })): WorkoutSpec => ({
    warmup: [step({ cue: 'Easy', seconds: 900, target: { unit: 'hr_zone', low: 1, high: 2 } })],
    main: [{ kind: 'repeat', label: 'Threshold', reps: 5, steps: [rep, jog] }],
    cooldown: [step({ cue: 'Easy', seconds: 600, target: { unit: 'hr_zone', low: 1, high: null } })],
  })

  it('puts the jog between run reps on an easy pace band and keeps HR on the long easy steps', () => {
    const r = checkWorkout(track(step({ cue: 'Jog', metres: 400, target: { unit: 'hr_zone', low: 1, high: null } })), ctx('run'))
    expect(r.ok).toBe(true)
    const rep = r.spec.main[0] as Extract<WorkoutSpec['main'][number], { kind: 'repeat' }>
    expect(rep.steps[1]!.target).toEqual({ unit: 'pace_zone', low: 1, high: 2 })
    expect(rep.steps[0]!.target?.unit).toBe('pace')
    expect(r.spec.warmup[0]!.target?.unit).toBe('hr_zone')
    expect(r.fixes.some((f) => f.path === 'main[0].steps[1]' && /Z1–Z2 pace/.test(f.message))).toBe(true)
    expect(r.text).toContain('- Jog 400mtr Z1-Z2 Pace\n')
  })

  it('turns an HR recovery between bike reps into an easy power band', () => {
    const spec: WorkoutSpec = {
      warmup: [step({ seconds: 600, target: { unit: 'pct_ftp', low: 50, high: 65 } })],
      main: [
        {
          kind: 'repeat',
          label: null,
          reps: 5,
          steps: [
            step({ seconds: 180, target: { unit: 'pct_ftp', low: 110, high: 120 } }),
            step({ seconds: 180, target: { unit: 'hr_zone', low: 1, high: 2 } }),
          ],
        },
      ],
      cooldown: [step({ seconds: 600, target: { unit: 'pct_ftp', low: 50, high: 60 } })],
    }
    const r = checkWorkout(spec, ctx('bike'))
    const rep = r.spec.main[0] as Extract<WorkoutSpec['main'][number], { kind: 'repeat' }>
    expect(rep.steps[1]!.target).toEqual({ unit: 'pct_ftp', low: 45, high: 55 })
  })

  it('reports a short hard rep held to heart rate', () => {
    const r = checkWorkout(
      track(step({ cue: 'Jog', seconds: 90, target: null }), step({ cue: 'Rep', seconds: 180, target: { unit: 'pct_lthr', low: 98, high: 102 } })),
      ctx('run'),
    )
    expect(r.ok).toBe(false)
    expect(r.problems).toEqual([{ path: 'main[0].steps[0]', message: expect.stringMatching(/held to heart rate.*use pace/) }])
  })

  it('leaves a long recovery and a long tempo block on heart rate', () => {
    const spec: WorkoutSpec = {
      warmup: [],
      main: [
        main({ cue: 'Steady', seconds: 1200, target: { unit: 'hr_zone', low: 2, high: 3 } }),
        {
          kind: 'repeat',
          label: null,
          reps: 2,
          steps: [
            step({ cue: 'Tempo', seconds: 900, target: { unit: 'hr_zone', low: 3, high: null } }),
            step({ cue: 'Easy', seconds: 360, target: { unit: 'hr_zone', low: 1, high: null } }),
          ],
        },
      ],
      cooldown: [],
    }
    const r = checkWorkout(spec, ctx('run'))
    const rep = r.spec.main[1] as Extract<WorkoutSpec['main'][number], { kind: 'repeat' }>
    expect(rep.steps[1]!.target?.unit).toBe('hr_zone')
    expect(r.problems).toEqual([])
  })
})
