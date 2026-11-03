import { describe, expect, it } from 'vitest'
import athlete from './fixtures/intervals-athlete.json'
import { strictJsonSchema } from '../../server/services/plan/weekFill'
import { checkWeek, fillWeekSchema, fixedRuleInputs, type FillWeek } from '../../server/services/plan/weekCheck'
import type { WorkoutSettingsResult } from '../../server/services/workouts/settings'
import { sportSettingsFromIntervals } from '~~/shared/workout/resolve'
import { BLANK_STEP, type SpecStep, type WorkoutSpec } from '~~/shared/workout/spec'
import type { PlanSessionAi } from '~~/shared/schemas/plan'

const sport = (raw: unknown) => sportSettingsFromIntervals(raw as Record<string, unknown>, athlete.icu_resting_hr)
const settings: WorkoutSettingsResult = {
  settings: { bike: sport(athlete.ride), run: sport(athlete.run), swim: sport(athlete.swim) },
  zoneCounts: { bike: { power: 7, hr: 7, pace: 7 }, run: { power: 7, hr: 7, pace: 7 }, swim: { power: 7, hr: 7, pace: 7 } },
  source: 'cached',
  fetchedAt: null,
}
const step = (s: Partial<SpecStep>): SpecStep => ({ ...BLANK_STEP, ...s })
const steady = (seconds: number, low: number, high: number): WorkoutSpec => ({
  warmup: [],
  main: [{ kind: 'step', ...step({ seconds, target: { unit: 'pct_ftp', low, high } }) }],
  cooldown: [],
})
const session = (s: Partial<FillWeek['sessions'][number]>): FillWeek['sessions'][number] => ({
  day: 1,
  slot: 'pm',
  type: 'bike',
  title: 'Ride',
  description: null,
  minutes: 60,
  intent: 'easy',
  workout: steady(3600, 55, 70),
  ...s,
})

describe('week fill schema', () => {
  it('is OpenAI strict-mode compatible', () => {
    const js = strictJsonSchema(fillWeekSchema)
    const text = JSON.stringify(js)
    expect(text).not.toMatch(/"const"|"oneOf"|"\$schema"/)
    const walk = (n: unknown) => {
      if (!n || typeof n !== 'object') return
      const o = n as Record<string, unknown>
      if (o.type === 'object') {
        expect(o.additionalProperties).toBe(false)
        expect([...(o.required as string[])].sort()).toEqual(Object.keys(o.properties as object).sort())
      }
      Object.values(o).forEach(walk)
    }
    walk(js)
  })
})

describe('checkWeek', () => {
  const weekOf = '2026-11-09'

  it('drops 0-minute "rest" sessions and judges intensity by the workout, not the title', () => {
    const week: FillWeek = {
      rationale: '',
      sessions: [
        session({ day: 2, title: 'VO2-style, moderated', intent: 'moderate', workout: steady(3600, 60, 70) }),
        session({ day: 3, type: 'run', title: 'Easy run', workout: { warmup: [], main: [{ kind: 'step', ...step({ seconds: 2700, target: { unit: 'hr_zone', low: 1, high: 2 } }) }], cooldown: [] }, minutes: 45 }),
        session({ day: 5, type: 'strength', title: 'Rest day', minutes: 0, workout: null }),
      ],
    }
    const c = checkWeek(week, weekOf, null, settings, [])
    expect(c.sessions.map((s) => s.title)).toEqual(['VO2-style, moderated', 'Easy run'])
    expect(c.rules.hardDays).toBe(0)
    expect(c.weekProblems).toEqual([])
  })

  it('flags a hard workout on consecutive days and the weekly volume', () => {
    const hard = steady(3600, 95, 100)
    const week: FillWeek = {
      rationale: '',
      sessions: [session({ day: 2, intent: 'hard', workout: hard }), session({ day: 3, intent: 'hard', workout: hard })],
    }
    const c = checkWeek(week, weekOf, 600, settings, [])
    expect(c.rules.hardDays).toBe(2)
    expect(c.weekProblems.join(' | ')).toMatch(/consecutive days.*The week is \d+ min; the outline asks for 540–660/)
  })

  it('asks for a workout on every swim / bike / run, and counts fixed tests as hard', () => {
    const test = { weekNumber: 2, dayOfWeek: 4, sessionKey: 'thu_ftp_test', type: 'test', title: 'FTP test', durationMin: 60, target: {} } as PlanSessionAi
    const week: FillWeek = { rationale: '', sessions: [session({ day: 3, intent: 'hard', workout: steady(3600, 95, 100) }), session({ day: 6, type: 'run', workout: null })] }
    const c = checkWeek(week, weekOf, null, settings, fixedRuleInputs([test], weekOf))
    expect(c.sessions[1]!.problems).toEqual(['needs a workout'])
    expect(c.weekProblems.join()).toMatch(/consecutive days/)
  })
})
