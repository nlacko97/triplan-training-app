import { describe, expect, it } from 'vitest'
import { COACH_TOOLS } from '../../server/services/coachTools/registry'
import { toAnthropicTools, toOpenAITools } from '../../server/services/coachTools/adapters'

describe('Anthropic tool format', () => {
  it('emits name / description / input_schema objects', () => {
    const tools = toAnthropicTools(COACH_TOOLS)
    expect(tools).toHaveLength(COACH_TOOLS.length)
    const detail = tools.find((t) => t.name === 'get_activity_detail')!
    expect(Object.keys(detail).sort()).toEqual(['description', 'input_schema', 'name'])
    expect(detail.input_schema).toMatchObject({
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' }, streams: { type: 'boolean' } },
    })
    expect(detail.input_schema).not.toHaveProperty('$schema')
    // Every input schema is a top-level object, as the Messages API requires.
    for (const t of tools) expect(t.input_schema.type).toBe('object')
  })
})

describe('OpenAI tool format', () => {
  it('emits function tools with JSON Schema parameters', () => {
    const tools = toOpenAITools(COACH_TOOLS)
    const week = tools.find((t) => t.function.name === 'propose_week')!
    expect(week.type).toBe('function')
    expect(week.function.strict).toBe(false)
    const params = week.function.parameters as { properties: Record<string, { type?: string; items?: { properties?: Record<string, { enum?: string[] }> } }> }
    expect(params.properties.sessions!.type).toBe('array')
    expect(params.properties.sessions!.items!.properties!.intensity!.enum).toEqual(['rest', 'easy', 'moderate', 'hard'])
    expect(JSON.stringify(tools)).not.toContain('$schema')
  })
})
