import OpenAI from 'openai'

/**
 * Lazy OpenAI client. Created on first use so a missing key surfaces as a 503
 * from the route that actually needed AI, not at boot.
 *
 * timeout: 150 s — gpt-5-mini with reasoning + large structured-JSON output
 * routinely takes 60-120 s for plan generation; 90 s was triggering false
 * timeouts on legitimate calls and burning the validation-retry budget.
 *
 * maxRetries: 0 — the SDK's automatic retry is opaque (no logging, fixed
 * policy). We keep it off and run our own bounded, logged retry in the
 * generator (`createChatWithRetry`): transient network/infra errors
 * (ECONNRESET, socket hang-ups, 429, 5xx) are retried with backoff so a single
 * blip doesn't throw away a whole multi-block plan, while 4xx fails fast
 * instead of re-buying the same error.
 */

let _client: OpenAI | null = null

export function useOpenAi(): OpenAI {
  if (_client) return _client
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    throw createError({
      statusCode: 503,
      statusMessage: 'OpenAI is not configured. Set OPENAI_API_KEY.',
    })
  }
  _client = new OpenAI({ apiKey, timeout: 150_000, maxRetries: 0 })
  return _client
}

/** Reasoning models take `reasoning_effort` and reject a custom `temperature`. */
export function isReasoningModel(model: string): boolean {
  return /^(gpt-[5-9]|o\d)/.test(model) && !model.includes('chat-latest')
}
