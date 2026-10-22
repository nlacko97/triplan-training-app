import { describe, it, expect } from 'vitest'
import { buildIntervalsEvent, buildDescription, eventContentHash, type PushableSession } from '~~/server/services/sync/workoutPush'
import { parseWorkout } from '~~/shared/workout/parse'
import type { SessionTarget } from '~~/shared/schemas/plan'

/**
 * The converter turns a planned session's structured blocks into intervals.icu
 * text-syntax. These lock in the two sports we push today (bike → %FTP / POWER,
 * run → zones / PACE) and the structural rules: reps render as `Nx` groups,
 * warmup/cooldown keep their keyword, untargeted steps stay steady.
 */

function bike(target: SessionTarget): PushableSession {
  return { type: 'bike', title: 'VO2 bike', description: null, durationMin: 60, target, scheduledDate: '2026-06-04' }
}
function run(target: SessionTarget): PushableSession {
  return { type: 'run', title: 'Z2 run', description: null, durationMin: 45, target, scheduledDate: '2026-06-05' }
}

describe('buildIntervalsEvent — event envelope', () => {
  it('maps bike → Ride / POWER with a morning local start and seconds moving_time', () => {
    const event = buildIntervalsEvent(
      bike({ structure: { blocks: [{ kind: 'main', durationMin: 60, target: { power: '65-75% FTP' } }] } }),
      { externalId: 'triplan-1-w1-key' },
    )
    expect(event.category).toBe('WORKOUT')
    expect(event.type).toBe('Ride')
    expect(event.target).toBe('POWER')
    expect(event.start_date_local).toBe('2026-06-04T06:00:00')
    expect(event.moving_time).toBe(3600)
    expect(event.external_id).toBe('triplan-1-w1-key')
    expect(event.name).toBe('VO2 bike')
  })

  it('maps run → Run / PACE', () => {
    const event = buildIntervalsEvent(
      run({ structure: { blocks: [{ kind: 'main', durationMin: 45, target: { zone: 'Z2' } }] } }),
      { externalId: 'x' },
    )
    expect(event.type).toBe('Run')
    expect(event.target).toBe('PACE')
  })

  it('refuses rest sessions', () => {
    expect(() =>
      buildIntervalsEvent(
        { type: 'rest', title: 'Off', description: null, durationMin: null, target: {}, scheduledDate: '2026-06-06' },
        { externalId: 'x' },
      ),
    ).toThrow(/no workout to push/)
  })
})

describe('buildDescription — bike (%FTP)', () => {
  it('renders warmup ramp, a reps set, and a cooldown', () => {
    const desc = buildDescription(
      bike({
        structure: {
          blocks: [
            { kind: 'warmup', durationMin: 15, target: { power: '55% FTP' } },
            {
              kind: 'set',
              durationMin: 4,
              reps: {
                count: 3,
                steps: [
                  { label: 'on', durationMin: 1, target: { power: '110-120% FTP' } },
                  { label: 'off', durationMin: 1, target: { power: '50%' } },
                ],
              },
            },
            { kind: 'cooldown', durationMin: 10, target: { power: '50% FTP' } },
          ],
        },
      }),
    )
    expect(desc).toBe(
      ['- Warmup 15m 55%', '', '3x', '- on 1m 110-120%', '- off 1m 50%', '', '- Cooldown 10m 50%'].join('\n'),
    )
  })

  it('prefers a power % but falls back to a zone token', () => {
    const desc = buildDescription(
      bike({ structure: { blocks: [{ kind: 'main', durationMin: 30, target: { zone: 'Z3 sweet spot' } }] } }),
    )
    expect(desc).toBe('- 30m Z3')
  })
})

describe('buildDescription — run (zones / pace)', () => {
  it('suffixes run zones with Pace so they are not read as power zones', () => {
    const desc = buildDescription(
      run({ structure: { blocks: [{ kind: 'main', durationMin: 45, target: { zone: 'Z2 endurance' } }] } }),
    )
    expect(desc).toBe('- 45m Z2 Pace')
  })

  it('falls back to an explicit pace when no zone is given', () => {
    const desc = buildDescription(
      run({ structure: { blocks: [{ kind: 'main', durationMin: 20, target: { pace: '4:30/km' } }] } }),
    )
    expect(desc).toBe('- 20m 4:30/km Pace')
  })

  it('leaves a step steady when no usable target exists', () => {
    const desc = buildDescription(
      run({ structure: { blocks: [{ kind: 'main', durationMin: 30, target: { rpe: 4 } }] } }),
    )
    expect(desc).toBe('- 30m')
  })

  // Regression: the model labels stride reps "20s stride" / "90s easy jog
  // recovery". Those `20s`/`90s` tokens, left in the label, were parsed as a
  // second duration and broke the whole workout. The cue must be the cleaned
  // descriptive text, placed BEFORE the real duration.
  it('strips duration tokens from rep labels and puts the cue first', () => {
    const desc = buildDescription(
      run({
        structure: {
          blocks: [
            { kind: 'warmup', label: 'Easy jog + strides', durationMin: 10, target: { zone: 'Z1' } },
            {
              kind: 'set',
              durationMin: 12,
              reps: {
                count: 6,
                steps: [
                  { label: '20s stride', durationMin: 1, target: { zone: 'Z5' } },
                  { label: '90s easy jog recovery', durationMin: 1, target: { zone: 'Z1' } },
                ],
              },
            },
            { kind: 'cooldown', label: 'Easy run', durationMin: 9, target: { zone: 'Z1' } },
          ],
        },
      }),
    )
    expect(desc).toBe(
      [
        '- Easy jog strides 10m Z1 Pace',
        '',
        '6x',
        '- stride 1m Z5 Pace',
        '- easy jog recovery 1m Z1 Pace',
        '',
        '- Easy run 9m Z1 Pace',
      ].join('\n'),
    )
    expect(desc).not.toMatch(/20s|90s/)
  })

  it('handles a zone range (en-dash) with the Pace suffix', () => {
    const desc = buildDescription(
      run({ structure: { blocks: [{ kind: 'main', durationMin: 30, target: { zone: 'Z1–Z2' } }] } }),
    )
    expect(desc).toBe('- 30m Z1-Z2 Pace')
  })
})

describe('buildDescription — durations & fallback', () => {
  it('renders sub-minute step durations as seconds', () => {
    const desc = buildDescription(
      bike({
        structure: {
          blocks: [
            { kind: 'set', durationMin: 5, reps: { count: 5, steps: [{ durationMin: 0.5, target: { power: '150%' } }, { durationMin: 0.5, target: { power: '40%' } }] } },
          ],
        },
      }),
    )
    expect(desc).toBe(['5x', '- 30s 150%', '- 30s 40%'].join('\n'))
  })

  it('falls back to a single steady step for a structureless session', () => {
    const desc = buildDescription({
      type: 'bike',
      title: 'Easy spin',
      description: 'Just spin',
      durationMin: 40,
      target: { power: '60% FTP' },
      scheduledDate: '2026-06-04',
    })
    expect(desc).toBe('- 40m 60%')
  })
})

describe('builder text sessions', () => {
  const text = 'Warmup\n- 15m Z1 Pace\n\nMain set 5x\n- 3m Z4 Pace\n- 2m Z1 HR\n\n- 10m Z1 Pace'

  it('sends workoutText verbatim, ignoring the blocks', () => {
    const s = run({ workoutText: text, structure: { blocks: [{ kind: 'main', durationMin: 45, target: { zone: 'Z2' } }] } })
    expect(buildDescription(s)).toBe(text)
  })

  it('lets intervals compute the duration and derives the event target from the steps', () => {
    const run1 = buildIntervalsEvent(run({ workoutText: text }), { externalId: 'x' })
    expect(run1.moving_time).toBeUndefined()
    expect(run1.target).toBe('PACE')
    const ride = buildIntervalsEvent(bike({ workoutText: '- 30m Z2 HR' }), { externalId: 'x' })
    expect(ride.target).toBe('HR')
    const free = buildIntervalsEvent(bike({ workoutText: '- 30m freeride' }), { externalId: 'x' })
    expect('target' in free).toBe(false)
  })

  it('content hash changes with the text and the date, not with unrelated fields', () => {
    const a = buildIntervalsEvent(run({ workoutText: text }), { externalId: 'x' })
    const b = buildIntervalsEvent({ ...run({ workoutText: text }), durationMin: 99 }, { externalId: 'x' })
    const c = buildIntervalsEvent(run({ workoutText: text + '\n- 5m Z1 Pace' }), { externalId: 'x' })
    const d = buildIntervalsEvent({ ...run({ workoutText: text }), scheduledDate: '2026-06-06' }, { externalId: 'x' })
    expect(eventContentHash(a)).toBe(eventContentHash(b))
    expect(eventContentHash(a)).not.toBe(eventContentHash(c))
    expect(eventContentHash(a)).not.toBe(eventContentHash(d))
  })
})

describe('generated descriptions parse cleanly with the builder parser', () => {
  it('AI-block conversions produce no warnings or dropped steps', () => {
    const desc = buildDescription(
      run({
        structure: {
          blocks: [
            { kind: 'warmup', label: 'Easy 15 min', durationMin: 15, target: { zone: 'Z1' } },
            { kind: 'set', durationMin: 25, reps: { count: 5, steps: [{ label: '3\' hard', durationMin: 3, target: { zone: 'Z4' } }, { label: 'jog', durationMin: 2, target: { zone: 'Z1' } }] } },
            { kind: 'cooldown', durationMin: 10, target: { pace: '5:30/km' } },
          ],
        },
      }),
    )
    const r = parseWorkout(desc, { sport: 'run' })
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([])
    expect(r.doc.steps).toHaveLength(3)
  })
})
