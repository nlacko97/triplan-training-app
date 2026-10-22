import { describe, it, expect } from 'vitest'
import {
  COACH_RESPONSE_FORMAT,
  coachReplyWireSchema,
  normalizeWireReply,
} from '~~/server/services/coach/wire-schema'
import { coachAssistantReplySchema } from '~~/shared/schemas/coach'
import { buildCoachRequestParams, coachModel } from '~~/server/services/coach/openai'

/**
 * Strict Structured Outputs invariants. OpenAI rejects a strict schema where
 * any object property is not `required`, where `additionalProperties` is not
 * false, or that uses unsupported keywords — catch those here, not at runtime.
 */

type Node = Record<string, unknown>

function walk(node: unknown, visit: (n: Node, path: string) => void, path = '#') {
  if (Array.isArray(node)) node.forEach((v, i) => walk(v, visit, `${path}/${i}`))
  else if (node && typeof node === 'object') {
    visit(node as Node, path)
    for (const [k, v] of Object.entries(node as Node)) walk(v, visit, `${path}/${k}`)
  }
}

describe('COACH_RESPONSE_FORMAT', () => {
  const schema = COACH_RESPONSE_FORMAT.json_schema.schema

  it('is a strict json_schema', () => {
    expect(COACH_RESPONSE_FORMAT.type).toBe('json_schema')
    expect(COACH_RESPONSE_FORMAT.json_schema.strict).toBe(true)
    expect(COACH_RESPONSE_FORMAT.json_schema.name).toBe('coach_reply')
  })

  it('requires every property and forbids additional properties', () => {
    const problems: string[] = []
    walk(schema, (n, path) => {
      if (n.type !== 'object' || !n.properties) return
      const props = Object.keys(n.properties as Node).sort()
      const req = [...((n.required as string[]) ?? [])].sort()
      if (JSON.stringify(props) !== JSON.stringify(req)) problems.push(`${path}: required mismatch`)
      if (n.additionalProperties !== false) problems.push(`${path}: additionalProperties`)
    })
    expect(problems).toEqual([])
  })

  it('uses no keywords strict mode rejects', () => {
    const banned = new Set([
      'nullable',
      'minLength',
      'maxLength',
      'default',
      'format',
      'pattern',
      'minItems',
      'maxItems',
      'minimum',
      'maximum',
      'exclusiveMinimum',
      'exclusiveMaximum',
      'allOf',
      'not',
      'if',
    ])
    const found: string[] = []
    walk(schema, (n, path) => {
      for (const k of Object.keys(n)) {
        // `properties` maps user field names — those aren't keywords.
        if (banned.has(k) && !path.endsWith('/properties')) found.push(`${path}/${k}`)
      }
    })
    expect(found).toEqual([])
  })
})

describe('normalizeWireReply → coachAssistantReplySchema', () => {
  const nullTarget = {
    zone: null,
    rpe: null,
    pacePerKm: null,
    power: null,
    heartRate: null,
    distanceKm: null,
    intervals: null,
    notes: null,
    structure: null,
  }

  it('accepts a strict-mode reply with nulls for unused fields', () => {
    const wire = {
      assistantMessage: 'Shortened Thursday.',
      detectedIntent: 'plan_change',
      actions: [
        {
          type: 'update_session',
          sessionId: 42,
          changes: { type: null, title: null, description: null, durationMin: 45, target: null },
          reason: 'HRV 15% below baseline',
        },
        {
          type: 'add_session',
          weekNumber: 3,
          dayOfWeek: 6,
          sessionType: 'run',
          title: 'Easy run',
          description: null,
          durationMin: 40,
          target: {
            ...nullTarget,
            zone: 'Z2',
            structure: {
              blocks: [
                { kind: 'warmup', label: null, durationMin: 10, target: null, reps: null },
                {
                  kind: 'set',
                  label: null,
                  durationMin: 20,
                  target: null,
                  reps: {
                    count: 5,
                    steps: [
                      { label: 'on', durationMin: 2, target: { zone: 'Z3', rpe: null, pace: null, power: null, heartRate: null, notes: null } },
                      { label: null, durationMin: 2, target: null },
                    ],
                  },
                },
                { kind: 'cooldown', label: null, durationMin: 10, target: null, reps: null },
              ],
            },
          },
          reason: 'Aerobic top-up',
        },
      ],
      safetyNotes: [],
      followUpQuestions: [],
    }
    expect(coachReplyWireSchema.safeParse(wire).success).toBe(true)
    const parsed = coachAssistantReplySchema.safeParse(normalizeWireReply(wire))
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    const upd = parsed.data.actions[0]
    expect(upd?.type).toBe('update_session')
    if (upd?.type !== 'update_session') return
    expect(upd.changes).toEqual({ durationMin: 45 })
  })

  it('an all-null `changes` still fails domain validation (drives the retry)', () => {
    const wire = {
      assistantMessage: 'x',
      detectedIntent: 'plan_change',
      actions: [
        {
          type: 'update_session',
          sessionId: 1,
          changes: { type: null, title: null, description: null, durationMin: null, target: null },
          reason: 'noop',
        },
      ],
      safetyNotes: [],
      followUpQuestions: [],
    }
    expect(coachAssistantReplySchema.safeParse(normalizeWireReply(wire)).success).toBe(false)
  })
})

describe('coach request params', () => {
  const msgs = [{ role: 'user' as const, content: 'hi' }]

  it('defaults to gpt-5-mini, overridable via COACH_MODEL', () => {
    const prev = process.env.COACH_MODEL
    delete process.env.COACH_MODEL
    expect(coachModel()).toBe('gpt-5-mini')
    process.env.COACH_MODEL = 'gpt-4.1-mini'
    expect(coachModel()).toBe('gpt-4.1-mini')
    if (prev === undefined) delete process.env.COACH_MODEL
    else process.env.COACH_MODEL = prev
  })

  it('uses reasoning params for gpt-5 and temperature for legacy models', () => {
    const p5 = buildCoachRequestParams('gpt-5-mini', msgs)
    expect(p5.max_completion_tokens).toBeGreaterThan(4000)
    expect(p5.reasoning_effort).toBe('low')
    expect(p5.temperature).toBeUndefined()
    expect(p5.max_tokens).toBeUndefined()
    expect(p5.response_format).toBe(COACH_RESPONSE_FORMAT)

    const p4 = buildCoachRequestParams('gpt-4o-mini', msgs)
    expect(p4.temperature).toBe(0.3)
    expect(p4.reasoning_effort).toBeUndefined()
    expect(p4.max_completion_tokens).toBeUndefined()
  })
})
