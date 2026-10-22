import type OpenAI from 'openai'
import type { z } from 'zod'
import { useOpenAi } from '../plan/openai'
import {
  coachAssistantReplySchema,
  type CoachAssistantReply,
  type CoachMessageDto,
} from '~~/shared/schemas/coach'
import { COACH_SYSTEM_PROMPT, serializeContextForModel } from './prompt'
import type { CoachContextResult } from './context'
import { COACH_RESPONSE_FORMAT, normalizeWireReply } from './wire-schema'

/**
 * Coach completion call: Structured Outputs (strict json_schema, see
 * ./wire-schema) + Zod validation + one retry on validation failure so the
 * model can self-correct. Strict mode guarantees the shape; Zod still enforces
 * lengths/ranges/business rules the strict schema can't express.
 *
 * Model: gpt-5-mini (same family as the plan generator). Override with env
 * COACH_MODEL. Non-reasoning models (gpt-4o*, gpt-4.1*) still work: they get
 * temperature + max_tokens instead of reasoning_effort + max_completion_tokens.
 */

const DEFAULT_MODEL = 'gpt-5-mini'

export function coachModel(): string {
  return process.env.COACH_MODEL?.trim() || DEFAULT_MODEL
}

/**
 * Reasoning effort for gpt-5 family. 'low' (not the plan generator's
 * 'minimal'): the coach has to weigh load, recovery signals and policy caps
 * for one short reply, which is exactly where a little reasoning pays off, and
 * the output is small so there is no runaway-budget risk at this cap.
 */
const REASONING_EFFORT = 'low'

/**
 * max_completion_tokens covers reasoning + visible output for gpt-5. A full
 * 8-action reply with structured targets (strict mode emits every key, nulls
 * included) is ~4-6k tokens; 'low' reasoning adds ~1-4k. 16k leaves headroom
 * so we never truncate (finish_reason=length → unusable JSON) while capping
 * the worst case at ~$0.03/turn.
 */
const MAX_COMPLETION_TOKENS = 16_000
/** Non-reasoning fallback models (output only). */
const MAX_OUTPUT_TOKENS_LEGACY = 6_000

export type CoachCompletionResult = {
  reply: CoachAssistantReply
  model: string
  latencyMs: number
  usage: {
    promptTokens: number | null
    completionTokens: number | null
    totalTokens: number | null
  } | null
}

export async function generateCoachReply(args: {
  userMessage: string
  history: CoachMessageDto[]
  context: CoachContextResult
}): Promise<CoachCompletionResult> {
  const openai = useOpenAi()
  const historyMessages = trimHistory(args.history)
  const userPayload = JSON.stringify({
    user_message: args.userMessage,
    coach_context: serializeContextForModel(args.context),
  })

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: COACH_SYSTEM_PROMPT },
    ...historyMessages,
    { role: 'user', content: userPayload },
  ]

  const model = coachModel()
  const t0 = Date.now()
  const first = await callJson({
    openai,
    model,
    messages,
    schema: coachAssistantReplySchema,
  })
  if (first.ok) {
    return {
      reply: first.data,
      model,
      latencyMs: Date.now() - t0,
      usage: first.usage,
    }
  }

  // Retry once with validation errors appended so the model can self-correct.
  // No escalation to a bigger model — cost control. With strict mode the shape
  // is guaranteed, so remaining failures are length/range/business rules
  // (e.g. empty `changes`) that the error list lets the model fix.
  const retryMessages = [
    ...messages,
    {
      role: 'user' as const,
      content: `Your previous response did not match the required JSON schema. Errors: ${JSON.stringify(first.errors)}. Return a corrected JSON object that strictly matches the schema. Do not include prose.`,
    },
  ]
  const second = await callJson({
    openai,
    model,
    messages: retryMessages,
    schema: coachAssistantReplySchema,
  })
  // Both calls are billed — report the sum so ai_usage_log reflects real spend.
  const usage = sumUsage(first.usage, second.usage)
  if (second.ok) {
    return {
      reply: second.data,
      model,
      latencyMs: Date.now() - t0,
      usage,
    }
  }

  throw createError({
    statusCode: 502,
    statusMessage: 'AI coach returned an invalid response. Please rephrase and try again.',
    data: { issues: second.errors },
  })
}

/* ─────────────────────────── Internals ────────────────────────────────── */

type CallJsonArgs<S extends z.ZodTypeAny> = {
  openai: ReturnType<typeof useOpenAi>
  model: string
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  schema: S
}

type CallJsonResult<S extends z.ZodTypeAny> =
  | { ok: true; data: z.infer<S>; usage: CoachCompletionResult['usage'] }
  | { ok: false; errors: unknown; usage: CoachCompletionResult['usage'] }

export function isReasoningModel(model: string): boolean {
  return /^(gpt-5|o\d)/.test(model)
}

/** Build request params for the given model family. Exported for tests. */
export function buildCoachRequestParams(
  model: string,
  messages: CallJsonArgs<z.ZodTypeAny>['messages'],
): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
  const params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
    model,
    response_format: COACH_RESPONSE_FORMAT,
    messages,
  }
  if (isReasoningModel(model)) {
    // gpt-5 family rejects non-default temperature and `max_tokens`.
    params.max_completion_tokens = MAX_COMPLETION_TOKENS
    params.reasoning_effort = REASONING_EFFORT
  } else {
    params.temperature = 0.3
    params.max_tokens = MAX_OUTPUT_TOKENS_LEGACY
  }
  return params
}

async function callJson<S extends z.ZodTypeAny>(
  args: CallJsonArgs<S>,
): Promise<CallJsonResult<S>> {
  const resp = await args.openai.chat.completions.create(
    buildCoachRequestParams(args.model, args.messages),
  )
  const choice = resp.choices[0]
  const raw = choice?.message?.content ?? ''
  const usage = resp.usage
    ? {
        promptTokens: resp.usage.prompt_tokens ?? null,
        completionTokens: resp.usage.completion_tokens ?? null,
        totalTokens: resp.usage.total_tokens ?? null,
      }
    : null
  const refusal = choice?.message?.refusal
  if (refusal) {
    console.error('[coach] Model refusal:', refusal.slice(0, 400))
    return { ok: false, errors: { refusal: refusal.slice(0, 400) }, usage }
  }
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    const finish = choice?.finish_reason ?? 'unknown'
    const reasoningTokens = resp.usage?.completion_tokens_details?.reasoning_tokens ?? null
    console.error(
      '[coach] Non-JSON response from %s (finish=%s, completion=%s, reasoning=%s, rawLen=%d): %s',
      args.model,
      finish,
      resp.usage?.completion_tokens ?? '?',
      reasoningTokens ?? '?',
      raw.length,
      raw.slice(0, 400),
    )
    return {
      ok: false,
      errors: {
        parse: finish === 'length' ? 'response truncated (token limit)' : 'non-JSON response',
        raw: raw.slice(0, 200),
      },
      usage,
    }
  }
  // Strict mode emits every key with null for "not set"; drop those so the
  // domain schema sees its optional-field shape.
  const parsed = args.schema.safeParse(normalizeWireReply(json))
  if (parsed.success) return { ok: true, data: parsed.data, usage }
  console.error('[coach] Schema validation failed:', JSON.stringify(parsed.error.flatten()), '\nRaw:', raw.slice(0, 600))
  return { ok: false, errors: parsed.error.flatten(), usage }
}

function sumUsage(
  a: CoachCompletionResult['usage'],
  b: CoachCompletionResult['usage'],
): CoachCompletionResult['usage'] {
  if (!a) return b
  if (!b) return a
  const add = (x: number | null, y: number | null) => (x === null && y === null ? null : (x ?? 0) + (y ?? 0))
  return {
    promptTokens: add(a.promptTokens, b.promptTokens),
    completionTokens: add(a.completionTokens, b.completionTokens),
    totalTokens: add(a.totalTokens, b.totalTokens),
  }
}

/**
 * Keep the last 4 user/assistant turns (8 messages max). Enough for follow-up
 * continuity; trimming further to control token costs on every coach call.
 * Each message is truncated to 1200 chars — coach replies are naturally short,
 * and prior user turns rarely need their full text for context.
 */
function trimHistory(history: CoachMessageDto[]): Array<{ role: 'user' | 'assistant'; content: string }> {
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = []
  for (const m of history.slice(-8)) {
    if (m.role !== 'user' && m.role !== 'assistant') continue
    out.push({ role: m.role, content: m.content.slice(0, 1200) })
  }
  return out
}
