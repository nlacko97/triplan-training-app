import { useDb, schema } from '../db/client'

export type AiUsageInfo = {
  promptTokens: number | null
  completionTokens: number | null
  totalTokens: number | null
} | null

/**
 * Fire-and-forget usage logger. Never throws — logging failures must not
 * interrupt the main request flow. Call without await.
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
      createdAt: new Date(),
    })
    .catch((err: unknown) => {
      console.error('[ai-usage] Failed to log usage:', err)
    })
}
