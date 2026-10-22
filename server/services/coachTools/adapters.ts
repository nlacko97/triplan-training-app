import { z } from 'zod/v4'
import type { CoachTool } from './types'

/**
 * Provider tool formats, schemas only. The same `CoachTool` list feeds both;
 * the agent loop (not built yet) calls `runTool` with whatever arguments the
 * provider returns.
 */

export type JsonSchema = Record<string, unknown>

/** JSON Schema for a tool's input, without the `$schema` header providers don't want. */
export function inputJsonSchema(tool: CoachTool): JsonSchema {
  const { $schema: _drop, ...schema } = z.toJSONSchema(tool.input, { io: 'input' }) as JsonSchema
  void _drop
  return schema
}

/** Anthropic Messages API `tools` entries. */
export type AnthropicTool = { name: string; description: string; input_schema: JsonSchema }

export function toAnthropicTools(tools: CoachTool[]): AnthropicTool[] {
  return tools.map((t) => ({ name: t.name, description: t.description, input_schema: inputJsonSchema(t) }))
}

/**
 * OpenAI function-calling `tools` entries (Chat Completions shape; the
 * Responses API takes the inner object flattened with `type: 'function'`).
 * Not `strict`: strict mode requires every property to be required.
 */
export type OpenAITool = {
  type: 'function'
  function: { name: string; description: string; parameters: JsonSchema; strict: false }
}

export function toOpenAITools(tools: CoachTool[]): OpenAITool[] {
  return tools.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: inputJsonSchema(t), strict: false },
  }))
}
