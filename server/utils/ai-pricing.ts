/**
 * OpenAI list prices per 1M tokens (standard tier, ≤272k context), checked
 * 2026-10-22 on developers.openai.com/api/docs/pricing. One table for the
 * usage log (`ai_usage_log.cost_usd`), the coach budget and the admin page.
 * A model missing here costs $0 and is logged once, so add new models here.
 */
export type ModelPrice = { input: number; cachedInput: number; output: number }

export const AI_PRICING: Record<string, ModelPrice> = {
  'gpt-4o': { input: 2.5, cachedInput: 1.25, output: 10 },
  'gpt-4o-mini': { input: 0.15, cachedInput: 0.075, output: 0.6 },
  'gpt-4.1': { input: 2, cachedInput: 0.5, output: 8 },
  'gpt-4.1-mini': { input: 0.4, cachedInput: 0.1, output: 1.6 },
  'gpt-4.1-nano': { input: 0.1, cachedInput: 0.025, output: 0.4 },
  'gpt-5': { input: 1.25, cachedInput: 0.125, output: 10 },
  'gpt-5-mini': { input: 0.25, cachedInput: 0.025, output: 2 },
  'gpt-5-nano': { input: 0.05, cachedInput: 0.005, output: 0.4 },
  'gpt-5.1': { input: 1.25, cachedInput: 0.125, output: 10 },
  'gpt-5.2': { input: 1.75, cachedInput: 0.175, output: 14 },
  'gpt-5.4': { input: 2.5, cachedInput: 0.25, output: 15 },
  'gpt-5.4-mini': { input: 0.75, cachedInput: 0.075, output: 4.5 },
  'gpt-5.4-nano': { input: 0.2, cachedInput: 0.02, output: 1.25 },
  'gpt-5.5': { input: 5, cachedInput: 0.5, output: 30 },
  'gpt-5.6-sol': { input: 4, cachedInput: 0.4, output: 20 },
  'gpt-5.6-terra': { input: 2, cachedInput: 0.2, output: 12 },
  'gpt-5.6-luna': { input: 0.2, cachedInput: 0.02, output: 1.2 },
  'gpt-6-astra': { input: 10, cachedInput: 1, output: 50 },
  'gpt-6-sol': { input: 2, cachedInput: 0.2, output: 10 },
  'gpt-6.1-sol': { input: 2, cachedInput: 0.1, output: 10 },
  'gpt-6-luna': { input: 0.1, cachedInput: 0.01, output: 0.5 },
  o3: { input: 2, cachedInput: 0.5, output: 8 },
  'o3-mini': { input: 1.1, cachedInput: 0.55, output: 4.4 },
  'o4-mini': { input: 1.1, cachedInput: 0.275, output: 4.4 },
}

/** "gpt-5-mini-2025-08-07" → "gpt-5-mini". */
export function priceKey(model: string): string {
  return model.replace(/-\d{4}-\d{2}-\d{2}$/, '')
}

export function modelPrice(model: string): ModelPrice | null {
  return AI_PRICING[priceKey(model)] ?? null
}

export type TokenUsage = {
  promptTokens: number | null
  completionTokens: number | null
  totalTokens: number | null
  /** Part of promptTokens served from the prompt cache. */
  cachedTokens?: number | null
  /** Part of completionTokens spent reasoning. */
  reasoningTokens?: number | null
}

const warned = new Set<string>()

/** List-price USD for one call (or a summed turn). Null when the model is unpriced. */
export function aiCostUsd(model: string, usage: TokenUsage | null): number | null {
  if (!usage) return null
  const p = modelPrice(model)
  if (!p) {
    if (!warned.has(model)) {
      warned.add(model)
      console.warn('[ai-pricing] no price for model "%s"; counting as $0', model)
    }
    return null
  }
  const prompt = usage.promptTokens ?? 0
  const cached = Math.min(usage.cachedTokens ?? 0, prompt)
  const out = usage.completionTokens ?? 0
  return ((prompt - cached) * p.input + cached * p.cachedInput + out * p.output) / 1_000_000
}

export function addUsage(a: TokenUsage | null, b: TokenUsage | null): TokenUsage | null {
  if (!a) return b
  if (!b) return a
  const add = (x: number | null | undefined, y: number | null | undefined) =>
    x == null && y == null ? null : (x ?? 0) + (y ?? 0)
  return {
    promptTokens: add(a.promptTokens, b.promptTokens),
    completionTokens: add(a.completionTokens, b.completionTokens),
    totalTokens: add(a.totalTokens, b.totalTokens),
    cachedTokens: add(a.cachedTokens, b.cachedTokens),
    reasoningTokens: add(a.reasoningTokens, b.reasoningTokens),
  }
}
