import { describe, it, expect } from 'vitest'
import corpus from './fixtures/intervals-parse.json'
import athlete from './fixtures/intervals-athlete.json'
import { parseWorkout } from '~~/shared/workout/parse'
import { resolveWorkout, sportSettingsFromIntervals } from '~~/shared/workout/resolve'
import { fitHrSpeed, speedAtHr, type HrSpeedPoint } from '~~/shared/workout/hrPace'
import { workoutTemplates } from '~~/shared/workout/templates'
import { complete } from '~~/shared/workout/complete'
import {
  applyEdits,
  formatDistanceToken,
  formatDurationToken,
  formatTarget,
  retargetIntensity,
  setStepLength,
  setStepTarget,
} from '~~/shared/workout/edit'
import type { WorkoutStep } from '~~/shared/workout/types'

const settings = {
  bike: sportSettingsFromIntervals(athlete.ride as Record<string, unknown>, athlete.icu_resting_hr),
  run: sportSettingsFromIntervals(athlete.run as Record<string, unknown>, athlete.icu_resting_hr),
}

describe('HR → pace fit', () => {
  // Synthetic athlete: speed = 0.02·HR − 0.1 m/s (±0.05 alternating noise).
  const pts: HrSpeedPoint[] = []
  for (let hr = 125; hr <= 165; hr += 1) {
    pts.push({ hr, speed: 0.02 * hr - 0.1 + (hr % 3 === 0 ? 0.05 : -0.05), weight: 1 })
  }
  pts.push({ hr: 150, speed: 1.2, weight: 1 }) // a hill the GAP missed

  it('recovers the line and ignores outliers', () => {
    const m = fitHrSpeed(pts, 120)!
    expect(m.b).toBeCloseTo(0.02, 2)
    expect(1000 / speedAtHr(m, 153)!).toBeCloseTo(1000 / (0.02 * 153 - 0.1), -1)
    expect(m.n).toBe(pts.length - 1)
  })

  it('refuses to extrapolate far outside the data', () => {
    const m = fitHrSpeed(pts, 120)!
    expect(speedAtHr(m, 185)).toBeNull()
  })

  it('needs enough laps and a rising slope', () => {
    expect(fitHrSpeed(pts.slice(0, 5), 120)).toBeNull()
    expect(fitHrSpeed(pts.map((p) => ({ ...p, speed: 3 })), 120)).toBeNull()
  })

  it('adds the athlete pace to run HR target labels', () => {
    const m = fitHrSpeed(pts, 120)!
    const r = resolveWorkout(parseWorkout('- 30m Z2 HR\n- 10m Z1 HR', { sport: 'run' }).doc, 'run', {
      ...settings.run,
      hrSpeedModel: m,
    })
    const pace = (hr: number) => {
      const sec = Math.round(1000 / speedAtHr(m, hr)!)
      return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
    }
    expect(r.timeline[0]!.labels[0]).toContain(`138–153 bpm · ≈${pace(138)}–${pace(153)}/km`)
    expect(r.timeline[1]!.labels[0]).toContain(`slower than ≈${pace(138)}/km`)
  })
})

describe('templates', () => {
  for (const sport of ['run', 'bike'] as const) {
    for (const t of workoutTemplates(sport)) {
      it(`${sport}: ${t.name} parses cleanly`, () => {
        const r = parseWorkout(t.text, { sport })
        expect(r.doc.steps.length).toBeGreaterThan(0)
        expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([])
        expect(r.lines.filter((l) => l.kind === 'dropped')).toEqual([])
      })
    }
  }
})

describe('quick fixes', () => {
  const fixed = (text: string, sport: 'run' | 'bike' = 'run', pick = 0) => {
    const r = parseWorkout(text, { sport })
    const d = r.diagnostics.find((x) => x.fixes?.length)
    expect(d, text).toBeTruthy()
    return applyEdits(text, d!.fixes![pick]!.edits)
  }

  it.each([
    ['- 1.5m Z2 Pace', '- 1m30s Z2 Pace'],
    ['- 10min Z2 Pace', '- 10m Z2 Pace'],
    ['- 10 min Z2 Pace', '- 10m Z2 Pace'],
    ['- 10m 75%HR', '- 10m 75% HR'],
    ['- 10m Z2HR', '- 10m Z2 HR'],
    ['- 10m Z2-3 Pace', '- 10m Z2-Z3 Pace'],
    ['- 5m 4:30/km', '- 5m 4:30/km Pace'],
    ['- 5m 5:00 /km', '- 5m 5:00/km Pace'],
    ['- 5k Z2 Pace', '- 5km Z2 Pace'],
    ['- 400m Z5 Pace', '- 400mtr Z5 Pace'],
    ['- 5m 140 bpm', '- 5m bpm'],
    ['- 10m 5km Z2 Pace', '- 10m Z2 Pace'],
    ['- 10m Z2', '- 10m Z2 Pace'],
    ['- 10m 80%', '- 10m 80% Pace'],
    ['  - 10m Z2 Pace', '- 10m Z2 Pace'],
    ['10m Z2 Pace', '- 10m Z2 Pace'],
    ['x4\n- 5m Z4 Pace', '4x\n- 5m Z4 Pace'],
    ['4X\n- 5m Z4 Pace', '4x\n- 5m Z4 Pace'],
    ['3x\n\n- 5m Z4 Pace\n- 1m Z1 Pace', '3x\n- 5m Z4 Pace\n- 1m Z1 Pace'],
    ['3x\n- 5m Z4 Pace\n2x\n- 1m Z5 Pace', '3x\n- 5m Z4 Pace\n\n2x\n- 1m Z5 Pace'],
  ])('%j → %j', (input, output) => {
    expect(fixed(input)).toBe(output)
  })

  it('offers HR as the alternative for a bare zone on a run', () => {
    expect(fixed('- 10m Z2', 'run', 1)).toBe('- 10m Z2 HR')
  })

  it('fixed text has fewer problems than before (no regressions)', () => {
    const broken = [
      '- 1.5m 75%HR',
      '- 10min Z2-3',
      'Warm up\n- 10m Z1 Pace',
      '- 5m 140 bpm\n- 10m 5km 80%',
      'x4\n- 400m 4:30/km',
    ]
    for (const t of broken) {
      let text = t
      for (let i = 0; i < 10; i++) {
        const d = parseWorkout(text, { sport: 'run' }).diagnostics.find((x) => x.fixes?.length)
        if (!d) break
        const before = parseWorkout(text, { sport: 'run' }).diagnostics.length
        text = applyEdits(text, d.fixes![0]!.edits)
        expect(parseWorkout(text, { sport: 'run' }).diagnostics.length, `${t} → ${text}`).toBeLessThanOrEqual(before)
      }
    }
  })
})

describe('autocomplete', () => {
  const ctx = { sport: 'run' as const, settings: settings.run }
  const labels = (line: string, sport: 'run' | 'bike' = 'run') =>
    complete(line, line.length, { ...ctx, sport, settings: settings[sport] })?.items.map((i) => i.insert) ?? []

  it('suggests units after a number on a step line', () => {
    expect(labels('- 10')).toEqual(expect.arrayContaining(['10m', '10s', '10km', '10% Pace']))
    expect(labels('- 400')).toEqual(expect.arrayContaining(['400mtr']))
    expect(labels('- 10', 'bike')).toEqual(expect.arrayContaining(['10m', '10%']))
  })

  it('suggests a repeat on a non-step line', () => {
    expect(labels('Main set 5')).toEqual(['5x'])
  })

  it('suggests zones with the athlete numbers', () => {
    const r = complete('- 10m Z2', 8, ctx)!
    expect(r.from).toBe(6)
    expect(r.items.map((i) => i.insert)).toEqual(expect.arrayContaining(['Z2 Pace', 'Z2 HR', 'Z2-Z3 Pace']))
    expect(r.items.find((i) => i.insert === 'Z2 HR')!.detail).toMatch(/138–153 bpm/)
    expect(labels('- 30m Z1-')).toEqual(expect.arrayContaining(['Z1-Z2 Pace', 'Z1-Z2 HR']))
  })

  it('completes percent units and paces', () => {
    expect(labels('- 10m 80%')).toEqual(['80% Pace', '80% LTHR', '80% HR'])
    expect(labels('- 5m 4:30-4:45')).toEqual(['4:30-4:45/km Pace', '4:30-4:45/mi Pace'])
  })

  it('completes keywords only where they belong', () => {
    expect(labels('- 10m ra')).toEqual(['ramp'])
    expect(labels('- 10m fr', 'bike')).toEqual(['freeride'])
    expect(labels('- 10m fr', 'run')).toEqual([])
    expect(labels('war')).toEqual(['Warmup'])
  })

  it('every suggestion is read by the parser as a real token (never ignored)', () => {
    for (const sport of ['run', 'bike'] as const) {
      for (const line of ['- 10m 10', '- 10m Z', '- 10m Z1-', '- 10m 85%', '- 3m 4:30', '- 10m Z2']) {
        const r = complete(line, line.length, { sport, settings: settings[sport] })!
        for (const it of r.items) {
          const text = `${line.slice(0, r.from)}${it.insert}`
          const p = parseWorkout(text, { sport })
          const toks = p.lines[0]!.tokens.filter((t) => t.start >= r.from)
          expect(toks.length, text).toBeGreaterThan(0)
          expect(toks.every((t) => t.kind !== 'invalid' && t.kind !== 'cue'), text).toBe(true)
        }
      }
    }
  })
})

describe('edit helpers', () => {
  it('formats lengths intervals can read back', () => {
    expect(formatDurationToken(90)).toBe('1m30s')
    expect(formatDurationToken(5400)).toBe('1h30m')
    expect(formatDurationToken(45)).toBe('45s')
    expect(formatDistanceToken(1500)).toBe('1.5km')
    expect(formatDistanceToken(400)).toBe('400mtr')
    for (const sec of [5, 45, 60, 90, 600, 3599, 3600, 5415]) {
      expect(parseWorkout(`- ${formatDurationToken(sec)} 50%`, { sport: 'bike' }).doc.steps[0]!.duration).toBe(sec)
    }
  })

  it('formatTarget round-trips every target in the intervals corpus', () => {
    const cases = (corpus as { cases: Array<{ type: string; steps: WorkoutStep[] }> }).cases
    const all: WorkoutStep[] = cases.flatMap((c) => c.steps.flatMap((s) => (s.steps ? s.steps : [s])))
    let n = 0
    for (const st of all) {
      for (const kind of ['power', 'hr', 'pace'] as const) {
        const spec = st[kind]
        if (!spec || (kind === 'power' && spec.units === 'power_zone' && Number(spec.value ?? spec.start) > 7)) continue
        if (typeof (spec.value ?? spec.start) === 'string') continue
        const text = `- 5m ${formatTarget(kind, spec)}`
        const back = parseWorkout(text, { sport: kind === 'power' ? 'bike' : 'run' }).doc.steps[0]![kind]
        expect(back, text).toEqual(spec)
        n++
      }
    }
    expect(n).toBeGreaterThan(100)
  })

  it('setStepLength / setStepTarget rewrite only the right token', () => {
    const text = 'Main 3x\n- Hard 3m 88-94% 90rpm\n- Easy 2m 55%'
    const p = parseWorkout(text, { sport: 'bike' })
    expect(setStepLength(text, p, [0, 0], { duration: 270 })).toBe('Main 3x\n- Hard 4m30s 88-94% 90rpm\n- Easy 2m 55%')
    expect(setStepTarget(text, p, [0, 1], 'power', { units: '%ftp', value: 60 })).toBe('Main 3x\n- Hard 3m 88-94% 90rpm\n- Easy 2m 60%')
  })

  it('retargetIntensity keeps units and range width', () => {
    expect(retargetIntensity('power', { units: '%ftp', start: 88, end: 94 }, 0.91, 1.0, settings.bike)).toEqual({
      units: '%ftp',
      start: 97,
      end: 103,
    })
    expect(retargetIntensity('power', { units: 'power_zone', value: 2 }, 0.65, 0.98, settings.bike)).toEqual({
      units: 'power_zone',
      value: 4,
    })
    expect(retargetIntensity('pace', { units: 'secs/km', start: 270, end: 285 }, 1.13, 1.0, settings.run)).toEqual({
      units: 'secs/km',
      start: 305,
      end: 320,
    })
    expect(retargetIntensity('power', { units: 'power_zone', value: 'c1' }, 0.5, 0.6, settings.bike)).toBeNull()
  })
})
