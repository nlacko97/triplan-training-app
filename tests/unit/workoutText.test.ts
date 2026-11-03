import { describe, it, expect } from 'vitest'
import corpus from './fixtures/intervals-parse.json'
import athlete from './fixtures/intervals-athlete.json'
import { parseWorkout } from '~~/shared/workout/parse'
import { compareDocs } from '~~/shared/workout/compare'
import { resolveWorkout, sportSettingsFromIntervals } from '~~/shared/workout/resolve'
import { workoutToBlocks } from '~~/shared/workout/blocks'
import { sessionTargetSchema } from '~~/shared/schemas/plan'
import type { WorkoutStep } from '~~/shared/workout/types'

/**
 * The workout builder has to read text exactly the way intervals.icu does, or
 * the preview lies about what lands on the watch. The golden corpus was
 * captured from intervals' own parser (scripts/intervals-parse-corpus.mjs);
 * these tests hold our parser and resolver to it.
 */

type Case = {
  type: 'Run' | 'Ride' | 'Swim'
  description: string
  moving_time: number | null
  distance: number | null
  load: number | null
  steps: WorkoutStep[]
}
const cases = (corpus as { cases: Case[] }).cases
const sportOf = (c: Case): 'run' | 'bike' | 'swim' => (c.type === 'Run' ? 'run' : c.type === 'Swim' ? 'swim' : 'bike')
const settings = {
  bike: sportSettingsFromIntervals(athlete.ride as Record<string, unknown>, athlete.icu_resting_hr),
  run: sportSettingsFromIntervals(athlete.run as Record<string, unknown>, athlete.icu_resting_hr),
  swim: sportSettingsFromIntervals(athlete.swim as Record<string, unknown>, athlete.icu_resting_hr),
}

/**
 * Swim settings on intervals have no pace zones, and for a swim step it can't
 * pace (pace zone, HR or no target) intervals assumes 10 km/h. We estimate
 * from the athlete's threshold pace instead, so only swims paced by % or
 * absolute pace are held to intervals' estimates.
 */
const estimable = (c: Case): boolean => {
  if (c.type !== 'Swim') return true
  const flat = c.steps.flatMap((s) => s.steps ?? [s])
  return flat.every((s) => s.pace?.units !== 'pace_zone' && (s.distance === undefined || s.pace !== undefined))
}

/**
 * Known divergences. intervals runs the text through a markdown parser first,
 * and a space-indented bullet after an unspaced one ends up reordered. We flag
 * indented bullets with a warning instead of reproducing that.
 */
const KNOWN_DIVERGENT = new Set(['10m 50%\n* 5m 60%\n-5m 70%\n -  5m 80%\n+ 5m 90%'])

describe('parseWorkout matches intervals.icu', () => {
  it('has a meaningful corpus', () => {
    expect(cases.length).toBeGreaterThan(150)
  })

  for (const c of cases) {
    if (KNOWN_DIVERGENT.has(c.description)) continue
    it(`${c.type}: ${JSON.stringify(c.description).slice(0, 80)}`, () => {
      const { doc } = parseWorkout(c.description, { sport: sportOf(c) })
      expect(compareDocs(doc, { steps: c.steps })).toEqual([])
    })
  }
})

describe('resolveWorkout matches intervals.icu estimates', () => {
  const parsedOk = cases.filter(
    (c) =>
      !KNOWN_DIVERGENT.has(c.description) &&
      estimable(c) &&
      compareDocs(parseWorkout(c.description, { sport: sportOf(c) }).doc, { steps: c.steps }).length === 0,
  )

  it('total duration and distance (distance steps estimated from pace)', () => {
    for (const c of parsedOk) {
      const r = resolveWorkout(parseWorkout(c.description, { sport: sportOf(c) }).doc, sportOf(c), settings[sportOf(c)])
      expect(Math.abs(r.totals.duration - (c.moving_time ?? 0)), c.description).toBeLessThanOrEqual(1)
      expect(Math.abs(r.totals.distance - (c.distance ?? 0)), c.description).toBeLessThanOrEqual(2)
    }
  })

  it('training load within ±1 (or 0.5 % for huge loads)', () => {
    let checked = 0
    for (const c of parsedOk) {
      if (c.load == null) continue
      const r = resolveWorkout(parseWorkout(c.description, { sport: sportOf(c) }).doc, sportOf(c), settings[sportOf(c)])
      expect(r.totals.load, c.description).not.toBeNull()
      expect(Math.abs(r.totals.load! - c.load), c.description).toBeLessThanOrEqual(Math.max(1, c.load * 0.005))
      checked++
    }
    expect(checked).toBeGreaterThan(100)
  })
})

describe('parseWorkout grammar', () => {
  const run = (t: string) => parseWorkout(t, { sport: 'run' })
  const bike = (t: string) => parseWorkout(t, { sport: 'bike' })
  const msgs = (t: string, sport: 'run' | 'bike' = 'run') =>
    parseWorkout(t, { sport }).diagnostics.map((d) => d.message).join(' | ')

  it('reads a typical run session', () => {
    const { doc, lines } = run('Warmup\n- 15m Z1 Pace\n\nMain set 5x\n- Hard 3m Z5 Pace\n- Jog 2m Z1 Pace\n\nCooldown\n- 10m Z1 Pace')
    expect(doc.steps).toHaveLength(3)
    expect(doc.steps[0]).toEqual({ duration: 900, pace: { units: 'pace_zone', value: 1 }, warmup: true })
    expect(doc.steps[1]!.reps).toBe(5)
    expect(doc.steps[1]!.steps![0]).toEqual({ text: 'Hard', duration: 180, pace: { units: 'pace_zone', value: 5 } })
    expect(doc.steps[2]!.cooldown).toBe(true)
    expect(lines.map((l) => l.kind)).toEqual(['phase', 'step', 'blank', 'repeat', 'step', 'step', 'blank', 'phase', 'step'])
    expect(lines[5]!.stepPath).toEqual([1, 1])
  })

  it('treats a bare number after a duration as seconds, and says so', () => {
    const r = bike('- 5m 140 bpm')
    expect(r.doc.steps[0]).toEqual({ duration: 440 })
    expect(msgs('- 5m 140 bpm', 'bike')).toMatch(/extra seconds/)
  })

  it('warns that m is minutes on long run "distances"', () => {
    expect(run('- 400m Z5 Pace').doc.steps[0]!.duration).toBe(24000)
    expect(msgs('- 400m Z5 Pace')).toMatch(/400mtr/)
  })

  it('warns when a run uses a bare zone or percent (power)', () => {
    expect(msgs('- 10m Z2')).toMatch(/POWER zone/)
    expect(msgs('- 10m 80%')).toMatch(/% of FTP/)
    expect(msgs('- 10m Z2', 'bike')).toBe('')
  })

  it('ignores pace without the Pace keyword and explains', () => {
    expect(run('- 5m 4:30/km').doc.steps[0]).toEqual({ duration: 300 })
    expect(msgs('- 5m 4:30/km')).toMatch(/needs the word Pace/)
  })

  it('flags notes that look like steps, and wrong repeat forms', () => {
    expect(msgs('10m Z2 Pace')).toMatch(/no "- " in front/)
    expect(msgs('x4\n- 5m Z2 Pace')).toMatch(/lowercase "Nx"/)
    expect(msgs('4X\n- 5m Z2 Pace')).toMatch(/lowercase "Nx"/)
  })

  it('drops a repeat whose steps are separated by a blank line', () => {
    const r = run('3x\n\n- 5m Z4 Pace')
    expect(r.doc.steps).toEqual([{ duration: 300, pace: { units: 'pace_zone', value: 4 } }])
    expect(r.diagnostics.map((d) => d.message).join()).toMatch(/no steps/)
  })

  it('ignores nested repeats and keeps collecting into the outer one', () => {
    const r = bike('3x\n- 5m 90%\n2x\n- 1m 120%\n\n- 5m 50%')
    expect(r.doc.steps).toHaveLength(2)
    expect(r.doc.steps[0]!.steps).toHaveLength(2)
    expect(r.diagnostics.map((d) => d.message).join()).toMatch(/Nested repeats/)
  })

  it('drops bullets without a length: error with a target, info for a plain note', () => {
    const a = run('- Z2 Pace press lap')
    expect(a.doc.steps).toEqual([])
    expect(a.diagnostics[0]!.severity).toBe('error')
    const b = run('- keep the cadence high')
    expect(b.diagnostics[0]!.severity).toBe('info')
  })

  it('validates zone numbers against the zone count', () => {
    expect(bike('- 5m Z8').doc.steps[0]).toEqual({ duration: 300 })
    expect(parseWorkout('- 5m Z6 HR', { sport: 'run', zoneCounts: { hr: 5 } }).doc.steps[0]).toEqual({ duration: 300 })
  })

  it('tokenises lines for highlighting', () => {
    const { lines } = bike('- Hard 3m 105% 95rpm')
    expect(lines[0]!.tokens.map((t) => t.kind)).toEqual(['bullet', 'cue', 'duration', 'power', 'cadence'])
  })
})

describe('resolveWorkout', () => {
  it('resolves bike targets to watts with the athlete FTP', () => {
    const r = resolveWorkout(parseWorkout('- 10m 50-65%\n- 5m 220w\n- 5m Z2', { sport: 'bike' }).doc, 'bike', settings.bike)
    expect(r.timeline[0]!.labels[0]).toBe('50–65% FTP · 119–154 W')
    expect(r.timeline[1]!.labels[0]).toMatch(/^220 W · 93%/)
    expect(r.timeline[2]!.labels[0]).toMatch(/^Z2 Endurance · 130–178 W/)
    expect(r.timeline[2]!.zone).toBe(2)
  })

  it('resolves run pace targets to paces with the threshold pace', () => {
    const r = resolveWorkout(parseWorkout('- 1km Z2 Pace\n- 5m 4:30-4:45/km Pace', { sport: 'run' }).doc, 'run', settings.run)
    expect(r.timeline[0]!.estimated).toBe(true)
    // Z2 pace midpoint (77.5–87.7 % of threshold speed), as intervals estimates it.
    const z2 = ((77.5 + 87.7) / 2 / 100) * settings.run.thresholdPace!
    expect(r.timeline[0]!.duration).toBe(Math.round(1000 / z2))
    expect(r.timeline[1]!.labels[0]).toBe('4:30–4:45/km')
  })

  it('expands repeats into the timeline with rep indices', () => {
    const r = resolveWorkout(parseWorkout('3x\n- 1m 120%\n- 1m 50%', { sport: 'bike' }).doc, 'bike', settings.bike)
    expect(r.timeline).toHaveLength(6)
    expect(r.timeline[5]!.rep).toEqual({ index: 3, count: 3 })
    expect(r.timeline[5]!.start).toBe(300)
  })

  it('works without athlete settings (percent only, no load)', () => {
    const r = resolveWorkout(parseWorkout('- 10m 80%', { sport: 'bike' }).doc, 'bike', {})
    expect(r.timeline[0]!.labels[0]).toBe('80% FTP')
    expect(r.totals.load).toBeNull()
    expect(r.missing).toContain('FTP')
  })
})

describe('workoutToBlocks', () => {
  it('produces schema-valid plan blocks', () => {
    const text = 'Warmup\n- 15m Z1 Pace\n\n6x\n- Fast 400mtr Z5 Pace\n- Jog 200mtr Z1 Pace\n\nCooldown\n- 10m Z1 Pace'
    const r = resolveWorkout(parseWorkout(text, { sport: 'run' }).doc, 'run', settings.run)
    const blocks = workoutToBlocks(r)
    expect(blocks.map((b) => b.kind)).toEqual(['warmup', 'set', 'cooldown'])
    expect(blocks[1]!.reps!.count).toBe(6)
    expect(blocks[1]!.reps!.steps[0]!.label).toBe('Fast')
    expect(blocks[1]!.reps!.steps[0]!.target?.zone).toBe('Z5')
    expect(sessionTargetSchema.safeParse({ structure: { blocks } }).success).toBe(true)
  })

  it('stays within the block limits for very long workouts', () => {
    const text = Array.from({ length: 60 }, () => '- 1m 50%').join('\n')
    const r = resolveWorkout(parseWorkout(text, { sport: 'bike' }).doc, 'bike', settings.bike)
    const blocks = workoutToBlocks(r)
    expect(blocks).toHaveLength(40)
    expect(sessionTargetSchema.safeParse({ structure: { blocks } }).success).toBe(true)
  })
})

describe('compareDocs', () => {
  it('reports field-level differences', () => {
    const ours = parseWorkout('- 5m 90%', { sport: 'bike' }).doc
    const d = compareDocs(ours, { steps: [{ duration: 300, power: { units: '%ftp', value: 95 } }] })
    expect(d).toEqual([
      { path: '0', field: 'power', ours: { units: '%ftp', value: 90 }, theirs: { units: '%ftp', value: 95 } },
    ])
  })
})

describe('syntax help examples', () => {
  it('every example parses with no warnings or errors', async () => {
    const { syntaxExamples } = await import('~~/shared/workout/examples')
    for (const sport of ['run', 'bike'] as const) {
      for (const sec of syntaxExamples(sport)) {
        for (const it of sec.items) {
          const r = parseWorkout(it.code, { sport })
          expect(r.doc.steps.length, it.code).toBeGreaterThan(0)
          expect(r.diagnostics.filter((d) => d.severity !== 'info'), it.code).toEqual([])
        }
      }
    }
  })
})
