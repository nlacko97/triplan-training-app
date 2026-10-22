import { useDb, schema } from '../db/client'
import { aiCostUsd, type TokenUsage } from './ai-pricing'

export type AiUsageInfo = TokenUsage | null

/**
 * Fire-and-forget usage logger. Never throws — logging failures must not
 * interrupt the main request flow. Call without await. Stores the list-price
 * cost so budgets and the admin page sum one column.
 */
export function logAiUsage(
  userId: string,
  feature: string,
  model: string,
  usage: AiUsageInfo,
): void {
  if (!usage) return
  const db = useDb()
  db.insert(schema.aiUsageLog)
    .values({
      userId,
      feature,
      model,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.totalTokens,
      cachedTokens: usage.cachedTokens ?? null,
      reasoningTokens: usage.reasoningTokens ?? null,
      costUsd: aiCostUsd(model, usage),
      createdAt: new Date(),
    })
    .catch((err: unknown) => {
      console.error('[ai-usage] Failed to log usage:', err)
    })
}
