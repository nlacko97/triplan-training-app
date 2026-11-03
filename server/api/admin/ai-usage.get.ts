import { and, count, desc, eq, gte, sql, sum } from 'drizzle-orm'
import { requireAdmin } from '../../utils/require-admin'
import { useDb, schema } from '../../db/client'
import { aiCostUsd } from '../../utils/ai-pricing'
import { monthStart, monthlyBudgetUsd, chatModel, cheapModel } from '../../services/coachAgent/budget'

/**
 * Admin endpoint — AI usage stats for a rolling time window, plus each
 * athlete's spend this month against the coach budget.
 * Query param: ?days=30 (default 30, max 365)
 *
 * Cost is the list-price `cost_usd` stored per call (server/utils/ai-pricing.ts,
 * prompt-cache discount included). Rows logged before that column existed were
 * backfilled by migration 0014; any row still without a cost is priced here
 * from its tokens.
 */

function n(v: unknown): number {
  return Number(v) || 0
}

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const db = useDb()
  const L = schema.aiUsageLog

  const rawDays = Number(getQuery(event).days ?? 30)
  const days = Math.min(365, Math.max(1, Number.isFinite(rawDays) ? rawDays : 30))
  const since = new Date(Date.now() - days * 86_400_000)
  const fromIso = since.toISOString().slice(0, 10)
  const toIso = new Date().toISOString().slice(0, 10)

  const agg = {
    calls: count(),
    promptTokens: sum(L.promptTokens),
    completionTokens: sum(L.completionTokens),
    cachedTokens: sum(L.cachedTokens),
    totalTokens: sum(L.totalTokens),
    costUsd: sql<number>`coalesce(sum(${L.costUsd}), 0)::float8`,
    // Tokens of rows with no stored cost, priced below.
    unpricedPrompt: sql<number>`coalesce(sum(case when ${L.costUsd} is null then ${L.promptTokens} end), 0)::float8`,
    unpricedCompletion: sql<number>`coalesce(sum(case when ${L.costUsd} is null then ${L.completionTokens} end), 0)::float8`,
  }
  const dayExpr = sql<string>`(${L.createdAt} AT TIME ZONE 'UTC')::date`

  const [byModelRows, byFeatureRows, byDayRows, topUserRows, monthRows, turnRows] = await Promise.all([
    db.select({ model: L.model, ...agg }).from(L).where(gte(L.createdAt, since)).groupBy(L.model),
    db.select({ feature: L.feature, model: L.model, ...agg }).from(L).where(gte(L.createdAt, since)).groupBy(L.feature, L.model),
    db.select({ date: dayExpr.as('date'), model: L.model, ...agg }).from(L).where(gte(L.createdAt, since)).groupBy(dayExpr, L.model).orderBy(dayExpr),
    db
      .select({ userId: L.userId, email: schema.user.email, name: schema.user.name, model: L.model, ...agg })
      .from(L)
      .innerJoin(schema.user, eq(L.userId, schema.user.id))
      .where(gte(L.createdAt, since))
      .groupBy(L.userId, schema.user.email, schema.user.name, L.model),
    db
      .select({ userId: L.userId, email: schema.user.email, name: schema.user.name, role: schema.user.role, model: L.model, ...agg })
      .from(L)
      .innerJoin(schema.user, eq(L.userId, schema.user.id))
      .where(gte(L.createdAt, monthStart()))
      .groupBy(L.userId, schema.user.email, schema.user.name, schema.user.role, L.model),
    // Coach chat turns (one row per turn) in the window, per model.
    db
      .select({ model: L.model, ...agg })
      .from(L)
      .where(and(gte(L.createdAt, since), eq(L.feature, 'coach_chat')))
      .groupBy(L.model)
      .orderBy(desc(count())),
  ])

  type Agg = { model: string; calls: number; promptTokens: unknown; completionTokens: unknown; cachedTokens: unknown; costUsd: number; unpricedPrompt: number; unpricedCompletion: number }
  const cost = (r: Agg) =>
    n(r.costUsd) +
    (n(r.unpricedPrompt) + n(r.unpricedCompletion) > 0
      ? (aiCostUsd(r.model, { promptTokens: n(r.unpricedPrompt), completionTokens: n(r.unpricedCompletion), totalTokens: null }) ?? 0)
      : 0)
  const tally = () => ({ calls: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, estimatedCostUsd: 0 })
  const add = (acc: ReturnType<typeof tally>, r: Agg) => {
    acc.calls += n(r.calls)
    acc.promptTokens += n(r.promptTokens)
    acc.completionTokens += n(r.completionTokens)
    acc.cachedTokens += n(r.cachedTokens)
    acc.estimatedCostUsd += cost(r)
    return acc
  }

  const byModel = byModelRows
    .map((r) => ({ model: r.model, ...add(tally(), r) }))
    .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd)

  const featureMap = new Map<string, ReturnType<typeof tally>>()
  for (const r of byFeatureRows) featureMap.set(r.feature, add(featureMap.get(r.feature) ?? tally(), r))
  const byFeature = [...featureMap.entries()]
    .map(([feature, v]) => ({ feature, ...v }))
    .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd)

  const dayMap = new Map<string, ReturnType<typeof tally>>()
  for (const r of byDayRows) dayMap.set(String(r.date), add(dayMap.get(String(r.date)) ?? tally(), r))
  const byDay = Array.from({ length: days }, (_, i) => {
    const date = new Date(Date.now() - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10)
    return { date, ...(dayMap.get(date) ?? tally()) }
  })

  const userMap = new Map<string, { userId: string; email: string; name: string } & ReturnType<typeof tally>>()
  for (const r of topUserRows) {
    const u = userMap.get(r.userId) ?? { userId: r.userId, email: r.email, name: r.name, ...tally() }
    userMap.set(r.userId, { ...u, ...add(u, r) })
  }
  const topUsers = [...userMap.values()]
    .map((u) => ({ ...u, totalTokens: u.promptTokens + u.completionTokens }))
    .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd)
    .slice(0, 25)

  const budgetUsd = monthlyBudgetUsd()
  const monthMap = new Map<string, { userId: string; email: string; name: string; exempt: boolean } & ReturnType<typeof tally>>()
  for (const r of monthRows) {
    const u = monthMap.get(r.userId) ?? { userId: r.userId, email: r.email, name: r.name, exempt: r.role === 'admin', ...tally() }
    monthMap.set(r.userId, { ...u, ...add(u, r) })
  }
  const month = [...monthMap.values()]
    .map((u) => ({
      userId: u.userId,
      email: u.email,
      name: u.name,
      spentUsd: u.estimatedCostUsd,
      calls: u.calls,
      exempt: u.exempt,
      overBudget: !u.exempt && u.estimatedCostUsd >= budgetUsd,
    }))
    .sort((a, b) => b.spentUsd - a.spentUsd)

  const coachTurns = turnRows.map((r) => {
    const t = add(tally(), r)
    return {
      model: r.model,
      turns: t.calls,
      avgPromptTokens: t.calls ? Math.round(t.promptTokens / t.calls) : 0,
      avgCompletionTokens: t.calls ? Math.round(t.completionTokens / t.calls) : 0,
      cacheHitPct: t.promptTokens ? Math.round((t.cachedTokens / t.promptTokens) * 100) : 0,
      avgCostUsd: t.calls ? t.estimatedCostUsd / t.calls : 0,
    }
  })

  const summary = byModel.reduce(
    (acc, r) => {
      acc.estimatedCostUsd += r.estimatedCostUsd
      acc.totalPromptTokens += r.promptTokens
      acc.totalCompletionTokens += r.completionTokens
      acc.totalCalls += r.calls
      return acc
    },
    { estimatedCostUsd: 0, totalPromptTokens: 0, totalCompletionTokens: 0, totalTokens: 0, totalCalls: 0, uniqueUsers: userMap.size },
  )
  summary.totalTokens = summary.totalPromptTokens + summary.totalCompletionTokens

  return {
    period: { days, from: fromIso, to: toIso },
    summary,
    byModel,
    byFeature,
    byDay,
    topUsers,
    budget: {
      monthlyUsd: budgetUsd,
      monthStart: monthStart().toISOString().slice(0, 10),
      chatModel: chatModel(),
      fallbackModel: cheapModel(),
      users: month,
    },
    coachTurns,
  }
})
