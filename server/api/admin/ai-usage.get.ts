import { count, desc, eq, gte, sql, sum } from 'drizzle-orm'
import { requireAdmin } from '../../utils/require-admin'
import { useDb, schema } from '../../db/client'

/**
 * Admin endpoint — AI usage stats for a rolling time window.
 * Query param: ?days=30 (default 30, max 365)
 */

// OpenAI list prices per 1M tokens, current as of early 2026.
// Keep this in sync with the models we actually call; any model missing here
// is silently costed at $0 on the admin dashboard, which makes us blind to
// real spend (was happening for gpt-5 / gpt-5-mini until this table was filled).
const PRICING: Record<string, { promptPerM: number; completionPerM: number }> = {
  'gpt-4o': { promptPerM: 2.5, completionPerM: 10.0 },
  'gpt-4o-mini': { promptPerM: 0.15, completionPerM: 0.6 },
  'gpt-4.1': { promptPerM: 2.0, completionPerM: 8.0 },
  'gpt-4.1-mini': { promptPerM: 0.4, completionPerM: 1.6 },
  'gpt-4.1-nano': { promptPerM: 0.1, completionPerM: 0.4 },
  'gpt-5': { promptPerM: 1.25, completionPerM: 10.0 },
  'gpt-5-mini': { promptPerM: 0.25, completionPerM: 2.0 },
  'gpt-5-nano': { promptPerM: 0.05, completionPerM: 0.4 },
  o3: { promptPerM: 2.0, completionPerM: 8.0 },
  'o3-mini': { promptPerM: 0.55, completionPerM: 2.2 },
  'o4-mini': { promptPerM: 1.1, completionPerM: 4.4 },
}

function calcCost(model: string, promptTokens: number, completionTokens: number): number {
  const p = PRICING[model]
  if (!p) {
    // Log once per unknown model so we notice when we add a model and forget
    // to register pricing. Falling back to $0 is intentional — over-reporting
    // by guessing would be worse than under-reporting transparently.
    console.warn('[admin/ai-usage] no pricing for model "%s" — counting as $0', model)
    return 0
  }
  return (promptTokens * p.promptPerM + completionTokens * p.completionPerM) / 1_000_000
}

function n(v: unknown): number {
  return Number(v) || 0
}

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const db = useDb()

  const rawDays = Number(getQuery(event).days ?? 30)
  const days = Math.min(365, Math.max(1, Number.isFinite(rawDays) ? rawDays : 30))
  const since = new Date(Date.now() - days * 86_400_000)
  const fromIso = since.toISOString().slice(0, 10)
  const toIso = new Date().toISOString().slice(0, 10)

  // Run all queries in parallel
  const [summaryRows, byModelRows, byFeatureRows, rawByDay, topUserRows, userModelRows] =
    await Promise.all([
    // Total aggregates
    db
      .select({
        model: schema.aiUsageLog.model,
        calls: count(),
        promptTokens: sum(schema.aiUsageLog.promptTokens),
        completionTokens: sum(schema.aiUsageLog.completionTokens),
      })
      .from(schema.aiUsageLog)
      .where(gte(schema.aiUsageLog.createdAt, since))
      .groupBy(schema.aiUsageLog.model),

    // By model
    db
      .select({
        model: schema.aiUsageLog.model,
        calls: count(),
        promptTokens: sum(schema.aiUsageLog.promptTokens),
        completionTokens: sum(schema.aiUsageLog.completionTokens),
      })
      .from(schema.aiUsageLog)
      .where(gte(schema.aiUsageLog.createdAt, since))
      .groupBy(schema.aiUsageLog.model)
      .orderBy(desc(sum(schema.aiUsageLog.promptTokens))),

    // By feature + model (for cost breakdown)
    db
      .select({
        feature: schema.aiUsageLog.feature,
        model: schema.aiUsageLog.model,
        calls: count(),
        promptTokens: sum(schema.aiUsageLog.promptTokens),
        completionTokens: sum(schema.aiUsageLog.completionTokens),
      })
      .from(schema.aiUsageLog)
      .where(gte(schema.aiUsageLog.createdAt, since))
      .groupBy(schema.aiUsageLog.feature, schema.aiUsageLog.model)
      .orderBy(schema.aiUsageLog.feature),

    // By day + model (for chart, need model to compute cost)
    db
      .select({
        date: sql<string>`(${schema.aiUsageLog.createdAt} AT TIME ZONE 'UTC')::date`.as('date'),
        model: schema.aiUsageLog.model,
        calls: count(),
        promptTokens: sum(schema.aiUsageLog.promptTokens),
        completionTokens: sum(schema.aiUsageLog.completionTokens),
      })
      .from(schema.aiUsageLog)
      .where(gte(schema.aiUsageLog.createdAt, since))
      .groupBy(
        sql`(${schema.aiUsageLog.createdAt} AT TIME ZONE 'UTC')::date`,
        schema.aiUsageLog.model,
      )
      .orderBy(sql`(${schema.aiUsageLog.createdAt} AT TIME ZONE 'UTC')::date`),

    // Top users
    db
      .select({
        userId: schema.aiUsageLog.userId,
        email: schema.user.email,
        name: schema.user.name,
        calls: count(),
        promptTokens: sum(schema.aiUsageLog.promptTokens),
        completionTokens: sum(schema.aiUsageLog.completionTokens),
        totalTokens: sum(schema.aiUsageLog.totalTokens),
      })
      .from(schema.aiUsageLog)
      .innerJoin(schema.user, eq(schema.aiUsageLog.userId, schema.user.id))
      .where(gte(schema.aiUsageLog.createdAt, since))
      .groupBy(schema.aiUsageLog.userId, schema.user.email, schema.user.name)
      .orderBy(desc(sum(schema.aiUsageLog.totalTokens)))
      .limit(25),

    // By user + model — so per-user cost uses each user's actual model mix
    // instead of a blended rate.
    db
      .select({
        userId: schema.aiUsageLog.userId,
        model: schema.aiUsageLog.model,
        promptTokens: sum(schema.aiUsageLog.promptTokens),
        completionTokens: sum(schema.aiUsageLog.completionTokens),
      })
      .from(schema.aiUsageLog)
      .where(gte(schema.aiUsageLog.createdAt, since))
      .groupBy(schema.aiUsageLog.userId, schema.aiUsageLog.model),
  ])

  // ── Summary ──────────────────────────────────────────────────────────────
  let totalPromptTokens = 0
  let totalCompletionTokens = 0
  let totalCalls = 0
  let totalCostUsd = 0
  for (const row of summaryRows) {
    const pt = n(row.promptTokens)
    const ct = n(row.completionTokens)
    totalPromptTokens += pt
    totalCompletionTokens += ct
    totalCalls += n(row.calls)
    totalCostUsd += calcCost(row.model, pt, ct)
  }

  // ── By model ─────────────────────────────────────────────────────────────
  const byModel = byModelRows.map((r) => {
    const pt = n(r.promptTokens)
    const ct = n(r.completionTokens)
    return {
      model: r.model,
      calls: n(r.calls),
      promptTokens: pt,
      completionTokens: ct,
      estimatedCostUsd: calcCost(r.model, pt, ct),
    }
  })

  // ── By feature ───────────────────────────────────────────────────────────
  // Aggregate across models per feature
  const featureMap = new Map<
    string,
    { calls: number; promptTokens: number; completionTokens: number; estimatedCostUsd: number }
  >()
  for (const r of byFeatureRows) {
    const pt = n(r.promptTokens)
    const ct = n(r.completionTokens)
    const cost = calcCost(r.model, pt, ct)
    const existing = featureMap.get(r.feature) ?? {
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: 0,
    }
    featureMap.set(r.feature, {
      calls: existing.calls + n(r.calls),
      promptTokens: existing.promptTokens + pt,
      completionTokens: existing.completionTokens + ct,
      estimatedCostUsd: existing.estimatedCostUsd + cost,
    })
  }
  const byFeature = [...featureMap.entries()]
    .map(([feature, v]) => ({ feature, ...v }))
    .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd)

  // ── By day ───────────────────────────────────────────────────────────────
  // Aggregate per-day across models, fill zeros for days with no activity
  const dayMap = new Map<
    string,
    { calls: number; promptTokens: number; completionTokens: number; estimatedCostUsd: number }
  >()
  for (const r of rawByDay) {
    const date = String(r.date)
    const pt = n(r.promptTokens)
    const ct = n(r.completionTokens)
    const cost = calcCost(r.model, pt, ct)
    const existing = dayMap.get(date) ?? {
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: 0,
    }
    dayMap.set(date, {
      calls: existing.calls + n(r.calls),
      promptTokens: existing.promptTokens + pt,
      completionTokens: existing.completionTokens + ct,
      estimatedCostUsd: existing.estimatedCostUsd + cost,
    })
  }
  const byDay = Array.from({ length: days }, (_, i) => {
    const d = new Date(Date.now() - (days - 1 - i) * 86_400_000)
    const date = d.toISOString().slice(0, 10)
    return { date, ...(dayMap.get(date) ?? { calls: 0, promptTokens: 0, completionTokens: 0, estimatedCostUsd: 0 }) }
  })

  // ── Top users ─────────────────────────────────────────────────────────────
  const costByUser = new Map<string, number>()
  for (const r of userModelRows) {
    const cost = calcCost(r.model, n(r.promptTokens), n(r.completionTokens))
    costByUser.set(r.userId, (costByUser.get(r.userId) ?? 0) + cost)
  }
  const topUsers = topUserRows.map((r) => {
    const pt = n(r.promptTokens)
    const ct = n(r.completionTokens)
    const userTokens = n(r.totalTokens) || pt + ct
    return {
      userId: r.userId,
      email: r.email,
      name: r.name,
      calls: n(r.calls),
      promptTokens: pt,
      completionTokens: ct,
      totalTokens: userTokens,
      estimatedCostUsd: costByUser.get(r.userId) ?? 0,
    }
  })

  return {
    period: { days, from: fromIso, to: toIso },
    summary: {
      estimatedCostUsd: totalCostUsd,
      totalPromptTokens,
      totalCompletionTokens,
      totalTokens: totalPromptTokens + totalCompletionTokens,
      totalCalls,
      uniqueUsers: topUsers.length,
    },
    byModel,
    byFeature,
    byDay,
    topUsers,
  }
})
