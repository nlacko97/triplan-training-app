import type OpenAI from 'openai'
import type {
  ResponseCreateParamsStreaming,
  ResponseInputItem,
  ResponseOutputItem,
  ResponseStreamEvent,
  ResponseUsage,
} from 'openai/resources/responses/responses'
import { COACH_TOOLS, runTool } from '../coachTools/registry'
import { inputJsonSchema } from '../coachTools/adapters'
import type { CoachData, CoachTool, DraftWriter } from '../coachTools/types'
import { addUsage, aiCostUsd, type TokenUsage } from '../../utils/ai-pricing'
import { COACH_AGENT_SYSTEM_PROMPT } from './prompt'
import { collectEvidence, unsupportedClaims, verifyPrompt } from './verify'
import { COACH_TOOL_LABELS } from '~~/shared/schemas/coach'

/**
 * The tool-using coach: an OpenAI Responses API loop over the coach tools.
 *
 * Each round streams one model response; text deltas go straight to the
 * caller, function calls run against the athlete's `CoachData` (in parallel)
 * and their outputs are appended for the next round. Reasoning items are
 * carried between rounds (`store: false` + encrypted reasoning), so the model
 * keeps its plan across tool calls without OpenAI storing the conversation.
 * After `maxRounds` tool rounds the model must answer without tools.
 *
 * Proposal tools never write; their outputs are returned in `proposals` for
 * the caller to store as cards the athlete confirms.
 */

export type ChatTurn = { role: 'user' | 'assistant'; content: string }

export type AgentEvent =
  | { type: 'tool'; name: string; label: string }
  | { type: 'text'; delta: string }
  /** Discard the streamed text: the number check sent the draft back for a rewrite. */
  | { type: 'reset' }

export type ToolCallTrace = { name: string; args: unknown; ok: boolean; ms: number; outputChars: number; error?: string }

export type AgentProposal = { tool: string; output: Record<string, unknown> }

export type AgentResult = {
  text: string
  proposals: AgentProposal[]
  toolCalls: ToolCallTrace[]
  rounds: number
  model: string
  usage: TokenUsage | null
  costUsd: number | null
  latencyMs: number
  /** Time to the first streamed token of the reply, ms (null when nothing streamed). */
  ttftMs: number | null
  incomplete: boolean
  /** Number check (verify.ts): what the draft got wrong, and what the final answer still has. */
  verification: { flagged: string[]; retried: boolean; remaining: string[] }
}

/** The one SDK call the loop needs, injectable for tests. */
export type StreamResponses = (params: ResponseCreateParamsStreaming) => Promise<AsyncIterable<ResponseStreamEvent>>

export type AgentInput = {
  data: CoachData
  /** Saves week / session drafts (draft_* tools); without it those tools return an error. */
  drafts?: DraftWriter
  model: string
  /** Athlete context block (prompt.ts `buildAthleteContext`). */
  context: string
  history: ChatTurn[]
  message: string
  stream: StreamResponses
  onEvent?: (e: AgentEvent) => void
  tools?: CoachTool[]
  maxRounds?: number
  /** Routes an athlete's calls to the same cache shard. */
  cacheKey?: string
  /** Defaults to the coach chat prompt; the eval can swap it. */
  instructions?: string
}

export const MAX_TOOL_ROUNDS = 8
const DUPLICATE_CALL =
  'Duplicate call: same tool and arguments as earlier in this turn, so it was not run again; use that result. ' +
  'If a proposal came back with issues, change the sessions or explain the trade-off to the athlete, then answer.'
const MAX_OUTPUT_TOKENS = 12_000
const MAX_TOOL_OUTPUT_CHARS = 24_000

export function toolLabel(name: string): string {
  return COACH_TOOL_LABELS[name] ?? name
}

export function isReasoningModel(model: string): boolean {
  return /^(gpt-[56]|o\d)/.test(model) && !model.includes('chat-latest')
}

export function responsesTools(tools: CoachTool[]) {
  return tools.map((t) => ({
    type: 'function' as const,
    name: t.name,
    description: t.description,
    parameters: inputJsonSchema(t),
    strict: false,
  }))
}

export function openAiStream(client: OpenAI): StreamResponses {
  return async (params) => withRetry(() => client.responses.create(params))
}

/** One retry for rate limits, 5xx and dropped connections, before any token streamed. */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    const status = (err as { status?: number }).status
    const transient = status === 429 || (status !== undefined && status >= 500) || status === undefined
    if (!transient) throw err
    await new Promise((r) => setTimeout(r, 1500))
    return fn()
  }
}

function usageOf(u: ResponseUsage | undefined | null): TokenUsage | null {
  if (!u) return null
  return {
    promptTokens: u.input_tokens ?? null,
    completionTokens: u.output_tokens ?? null,
    totalTokens: u.total_tokens ?? null,
    cachedTokens: u.input_tokens_details?.cached_tokens ?? null,
    reasoningTokens: u.output_tokens_details?.reasoning_tokens ?? null,
  }
}

/**
 * Output items go back in as input for the next round. Reasoning items keep
 * their id + encrypted content; messages and calls drop server ids, which
 * `store: false` responses can't be referenced by.
 */
function asInput(item: ResponseOutputItem): ResponseInputItem | null {
  if (item.type === 'reasoning') return item as ResponseInputItem
  if (item.type === 'function_call') {
    return { type: 'function_call', call_id: item.call_id, name: item.name, arguments: item.arguments }
  }
  if (item.type === 'message') {
    const text = item.content.map((c) => (c.type === 'output_text' ? c.text : '')).join('')
    return text ? { role: 'assistant', content: text } : null
  }
  return null
}

function parseArgs(raw: string): unknown {
  if (!raw.trim()) return {}
  try {
    return JSON.parse(raw)
  } catch {
    return { __invalid_json: raw.slice(0, 200) }
  }
}

function toolOutput(result: Awaited<ReturnType<typeof runTool>>): string {
  const body = result.ok ? result.output : { error: result.error }
  const json = JSON.stringify(body)
  return json.length > MAX_TOOL_OUTPUT_CHARS
    ? JSON.stringify({ truncated: true, head: json.slice(0, MAX_TOOL_OUTPUT_CHARS) })
    : json
}

export async function runCoachAgent(input: AgentInput): Promise<AgentResult> {
  const t0 = Date.now()
  const tools = input.tools ?? COACH_TOOLS
  const maxRounds = input.maxRounds ?? MAX_TOOL_ROUNDS
  const reasoning = isReasoningModel(input.model)
  const conversation: ResponseInputItem[] = [
    { role: 'developer', content: input.context },
    ...input.history.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: input.message },
  ]

  const toolCalls: ToolCallTrace[] = []
  const proposals: AgentProposal[] = []
  const texts: string[] = []
  let usage: TokenUsage | null = null
  let rounds = 0
  let incomplete = false
  let ttftMs: number | null = null
  // name + arguments of every call this turn: a model that re-sends the same
  // call (seen with propose_week after a rule warning) gets an error, not a rerun.
  const seenCalls = new Set<string>()
  const seenProposals = new Set<string>()

  // What the model was given this turn, for the number check.
  const evidence: string[] = [input.context, input.message, ...input.history.map((m) => m.content)]
  let verification: AgentResult['verification'] = { flagged: [], retried: false, remaining: [] }

  for (let round = 0; ; round++) {
    rounds = round + 1
    const lastRound = round >= maxRounds
    const params = {
      model: input.model,
      instructions: input.instructions ?? COACH_AGENT_SYSTEM_PROMPT,
      input: conversation,
      tools: responsesTools(tools),
      tool_choice: lastRound ? 'none' : 'auto',
      parallel_tool_calls: true,
      stream: true,
      store: false,
      max_output_tokens: MAX_OUTPUT_TOKENS,
      ...(input.cacheKey ? { prompt_cache_key: input.cacheKey } : {}),
      ...(reasoning
        ? {
            // 'medium': at 'low' gpt-6-luna skipped reasoning on most turns; its reasoning tokens cost $0.50/M.
            reasoning: { effort: process.env.COACH_REASONING_EFFORT?.trim() || 'medium' },
            include: ['reasoning.encrypted_content'],
            text: { verbosity: 'medium' },
          }
        : { temperature: 0.4 }),
    } as unknown as ResponseCreateParamsStreaming

    const events = await input.stream(params)
    let output: ResponseOutputItem[] = []
    let roundText = ''
    for await (const ev of events) {
      if (ev.type === 'response.output_text.delta') {
        // A second text block in one turn (text, tools, more text) gets a paragraph break.
        ttftMs ??= Date.now() - t0
        if (!roundText && texts.length) input.onEvent?.({ type: 'text', delta: '\n\n' })
        roundText += ev.delta
        input.onEvent?.({ type: 'text', delta: ev.delta })
      } else if (ev.type === 'response.completed' || ev.type === 'response.incomplete') {
        output = ev.response.output
        usage = addUsage(usage, usageOf(ev.response.usage))
        if (ev.type === 'response.incomplete') incomplete = true
      } else if (ev.type === 'response.failed') {
        usage = addUsage(usage, usageOf(ev.response.usage))
        throw new Error(`Model call failed: ${ev.response.error?.message ?? 'unknown error'}`)
      } else if (ev.type === 'error') {
        throw new Error(`Model stream error: ${ev.message}`)
      }
    }
    if (roundText) texts.push(roundText)

    for (const item of output) {
      const asIn = asInput(item)
      if (asIn) conversation.push(asIn)
    }
    const calls = output.filter((i): i is Extract<ResponseOutputItem, { type: 'function_call' }> => i.type === 'function_call')
    if (!calls.length || incomplete) {
      // Final answer: one rewrite if it quotes numbers that exist nowhere in the data.
      const draft = texts.join('\n\n')
      if (!verification.retried && !incomplete && draft) {
        const bad = unsupportedClaims(draft, collectEvidence(evidence))
        if (bad.length) {
          verification = { flagged: bad.map((c) => c.text), retried: true, remaining: [] }
          input.onEvent?.({ type: 'reset' })
          input.onEvent?.({ type: 'tool', name: 'verify', label: 'Double-checking the numbers' })
          conversation.push({ role: 'developer', content: verifyPrompt(bad) })
          texts.length = 0
          continue
        }
      }
      break
    }

    const results = await Promise.all(
      calls.map(async (call) => {
        input.onEvent?.({ type: 'tool', name: call.name, label: toolLabel(call.name) })
        const args = parseArgs(call.arguments)
        const started = Date.now()
        const key = `${call.name}:${JSON.stringify(args)}`
        const result = seenCalls.has(key)
          ? ({ ok: false, error: DUPLICATE_CALL } as const)
          : await runTool(call.name, args, { data: input.data, drafts: input.drafts }, tools)
        seenCalls.add(key)
        return { call, args, result, ms: Date.now() - started, out: toolOutput(result) }
      }),
    )
    // Traces and proposals in call order, not completion order.
    for (const { call, args, result, ms, out } of results) {
      toolCalls.push({
        name: call.name,
        args,
        ok: result.ok,
        ms,
        outputChars: out.length,
        ...(result.ok ? {} : { error: result.error.slice(0, 300) }),
      })
      if (result.ok && result.output && typeof result.output === 'object' && 'proposal' in result.output) {
        const pkey = JSON.stringify((result.output as { proposal: unknown }).proposal)
        if (!seenProposals.has(pkey)) proposals.push({ tool: call.name, output: result.output as Record<string, unknown> })
        seenProposals.add(pkey)
      }
      conversation.push({ type: 'function_call_output', call_id: call.call_id, output: out })
      evidence.push(out)
    }
  }

  const text = texts.join('\n\n').trim()
  verification.remaining = [...new Set(unsupportedClaims(text, collectEvidence(evidence)).map((c) => c.text))]
  return {
    text,
    proposals,
    toolCalls,
    rounds,
    model: input.model,
    usage,
    costUsd: aiCostUsd(input.model, usage),
    latencyMs: Date.now() - t0,
    ttftMs,
    incomplete,
    verification,
  }
}
