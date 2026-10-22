import { describe, it, expect } from 'vitest'
import {
  sessionBlockKindSchema,
  planSessionsBatchSchema,
} from '~~/shared/schemas/plan'

/**
 * The block-kind parser is intentionally lenient: a strict enum used to reject
 * sensible-but-non-canonical kinds the model writes (e.g. "transition" for a
 * brick handover), forcing an expensive validation retry. These tests lock in
 * that ANY string normalises to one of the five renderable kinds instead.
 */
describe('sessionBlockKindSchema (lenient)', () => {
  it('passes canonical kinds through unchanged', () => {
    for (const k of ['warmup', 'main', 'set', 'cooldown', 'rest']) {
      expect(sessionBlockKindSchema.parse(k)).toBe(k)
    }
  })

  it('maps known synonyms to the nearest canonical kind', () => {
    expect(sessionBlockKindSchema.parse('transition')).toBe('main')
    expect(sessionBlockKindSchema.parse('Warm-up')).toBe('warmup')
    expect(sessionBlockKindSchema.parse('cool down')).toBe('cooldown')
    expect(sessionBlockKindSchema.parse('intervals')).toBe('set')
    expect(sessionBlockKindSchema.parse('tempo')).toBe('main')
  })

  it('falls back to "main" for anything unrecognised', () => {
    expect(sessionBlockKindSchema.parse('zwift_blast')).toBe('main')
    expect(sessionBlockKindSchema.parse('')).toBe('main')
  })
})

describe('planSessionsBatchSchema with a non-canonical block kind', () => {
  it('accepts a session whose block kind is "transition" (the bug report)', () => {
    const r = planSessionsBatchSchema.safeParse({
      sessions: [
        {
          weekNumber: 10,
          dayOfWeek: 6,
          sessionKey: 'sat_brick',
          type: 'brick',
          title: 'Race-sim brick',
          durationMin: 120,
          target: {
            zone: 'Z3',
            rpe: 6,
            structure: {
              blocks: [
                { kind: 'warmup', durationMin: 15, target: { zone: 'Z1' } },
                { kind: 'main', durationMin: 80, target: { zone: 'Z3' } },
                { kind: 'transition', durationMin: 5, target: { zone: 'Z2' } },
                { kind: 'main', durationMin: 15, target: { zone: 'Z3' } },
                { kind: 'cooldown', durationMin: 5, target: { zone: 'Z1' } },
              ],
            },
          },
        },
      ],
    })
    expect(r.success).toBe(true)
    if (r.success) {
      const kinds = r.data.sessions[0]!.target!.structure!.blocks.map((b) => b.kind)
      // the 'transition' block normalised to 'main'; all kinds are renderable
      expect(kinds).toEqual(['warmup', 'main', 'main', 'main', 'cooldown'])
    }
  })
})
