import { and, eq, gte, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'

/**
 * Models and the per-athlete monthly AI budget.
 *
 * Chat uses `COACH_MODEL` (default gpt-6-luna: ~$0.0015-0.003 per tool-using
 * turn at list price, measured 2026-10-22; gpt-6.1-sol coached better but cost
 * $0.03-0.07). Once an athlete's spend this calendar month (UTC, every feature
 * in ai_usage_log) reaches `COACH_MONTHLY_BUDGET_USD` (default $3), chat uses
 * `COACH_FALLBACK_MODEL` (default also gpt-6-luna, the cheapest) instead of
 * stopping. Debriefs always use the cheap model and skip the written summary
 * when over budget. Admins are not budgeted (same as the rate limit).
 */

export const DEFAULT_CHAT_MODEL = 'gpt-6-luna'
export const DEFAULT_CHEAP_MODEL = 'gpt-6-luna'
export const DEFAULT_MONTHLY_BUDGET_USD = 3

export function chatModel(): string {
  return process.env.COACH_MODEL?.trim() || DEFAULT_CHAT_MODEL
}

export function cheapModel(): string {
  return process.env.COACH_FALLBACK_MODEL?.trim() || DEFAULT_CHEAP_MODEL
}

export function monthlyBudgetUsd(): number {
  const v = Number(process.env.COACH_MONTHLY_BUDGET_USD)
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_MONTHLY_BUDGET_USD
}

export function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

export async function monthSpendUsd(userId: string, now = new Date()): Promise<number> {
  const L = schema.aiUsageLog
  const [row] = await useDb()
    .select({ usd: sql<number>`coalesce(sum(${L.costUsd}), 0)::float8` })
    .from(L)
    .where(and(eq(L.userId, userId), gte(L.createdAt, monthStart(now))))
  return Number(row?.usd ?? 0)
}

export type BudgetStatus = {
  spentUsd: number
  budgetUsd: number
  overBudget: boolean
  /** Admins are never budgeted. */
  exempt: boolean
}

export async function budgetStatus(userId: string): Promise<BudgetStatus> {
  const db = useDb()
  const [u, spentUsd] = await Promise.all([
    db.query.user.findFirst({ where: eq(schema.user.id, userId), columns: { role: true } }),
    monthSpendUsd(userId),
  ])
  const exempt = u?.role === 'admin'
  const budgetUsd = monthlyBudgetUsd()
  return { spentUsd, budgetUsd, exempt, overBudget: !exempt && spentUsd >= budgetUsd }
}

/** The chat model for this athlete right now, and whether it is the fallback. */
export async function pickChatModel(userId: string): Promise<{ model: string; fallback: boolean; budget: BudgetStatus }> {
  const budget = await budgetStatus(userId)
  return budget.overBudget
    ? { model: cheapModel(), fallback: true, budget }
    : { model: chatModel(), fallback: false, budget }
}
