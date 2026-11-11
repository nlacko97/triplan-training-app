import { and, count, desc, eq, gte, sql, sum } from 'drizzle-orm'
import { requireAdmin } from '../../utils/require-admin'
import { useDb, schema } from '../../db/client'
import { aiCostUsd } from '../../utils/ai-pricing'
import { monthStart, monthlyBudgetUsd, chatModel, cheapModel } from '../../services/coachAgent/budget'
import { RATE_LIMITS } from '../../utils/rate-limit'

/**
 * Admin endpoint — AI usage stats for a rolling time window, plus each
 * athlete's spend this month against the coach budget.
 * Query params: ?days=30 (default 30, max 365), ?hideDev=1 (drop dev scripts such as
 * coach_eval), ?hideAdmin=1 (drop admin accounts). The monthly budget block is never filtered.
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
  const q = getQuery(event)
  const flag = (v: unknown) => v === '1' || v === 'true'
  const hideDev = flag(q.hideDev)
  const hideAdmin = flag(q.hideAdmin)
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
  // Window filter shared by every windowed query below.
  const win = and(
    gte(L.createdAt, since),
    hideDev ? sql`${L.feature} not in ('coach_eval')` : undefined,
    hideAdmin ? sql`${L.userId} not in (select id from "user" where role = 'admin')` : undefined,
  )
  const dayExpr = sql<string>`(${L.createdAt} AT TIME ZONE 'UTC')::date`

  const [byModelRows, byFeatureRows, byDayRows, topUserRows, monthRows, turnRows, dayFeatureRows, userFeatureRows, activeDayRows, userDayRows, limitUseRows] = await Promise.all([
    db.select({ model: L.model, ...agg }).from(L).where(win).groupBy(L.model),
    db.select({ feature: L.feature, model: L.model, ...agg }).from(L).where(win).groupBy(L.feature, L.model),
    db.select({ date: dayExpr.as('date'), model: L.model, ...agg }).from(L).where(win).groupBy(dayExpr, L.model).orderBy(dayExpr),
    db
      .select({ userId: L.userId, email: schema.user.email, name: schema.user.name, model: L.model, ...agg })
      .from(L)
      .innerJoin(schema.user, eq(L.userId, schema.user.id))
      .where(win)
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
      .where(and(win, eq(L.feature, 'coach_chat')))
      .groupBy(L.model)
      .orderBy(desc(count())),
    // Day × feature (stacked daily chart + per-day table).
    db
      .select({ date: dayExpr.as('date'), feature: L.feature, model: L.model, ...agg })
      .from(L)
      .where(win)
      .groupBy(dayExpr, L.feature, L.model),
    // User × feature (who uses what).
    db
      .select({ userId: L.userId, feature: L.feature, model: L.model, ...agg })
      .from(L)
      .where(win)
      .groupBy(L.userId, L.feature, L.model),
    // Distinct active users per day.
    db
      .select({ date: dayExpr.as('date'), users: sql<number>`count(distinct ${L.userId})::int` })
      .from(L)
      .where(win)
      .groupBy(dayExpr),
    // User × day (active days, last active, peak day).
    db
      .select({ userId: L.userId, date: dayExpr.as('date'), model: L.model, ...agg })
      .from(L)
      .where(win)
      .groupBy(L.userId, dayExpr, L.model),
    // Rate-limit consumption per limit: events inside each limit's own window, per non-admin user.
    Promise.all(
      Object.values(RATE_LIMITS).map(async (lim) => {
        const rows = await db
          .select({ userId: schema.rateLimitEvents.userId, used: count() })
          .from(schema.rateLimitEvents)
          .innerJoin(schema.user, eq(schema.rateLimitEvents.userId, schema.user.id))
          .where(
            and(
              eq(schema.rateLimitEvents.key, lim.key),
              gte(schema.rateLimitEvents.occurredAt, new Date(Date.now() - lim.windowSeconds * 1000)),
              sql`${schema.user.role} is distinct from 'admin'`,
            ),
          )
          .groupBy(schema.rateLimitEvents.userId)
        return { lim, rows }
      }),
    ),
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

  // ── Day × feature ──────────────────────────────────────────────────────────
  const dayFeature = new Map<string, Map<string, ReturnType<typeof tally>>>()
  for (const r of dayFeatureRows) {
    const d = dayFeature.get(String(r.date)) ?? new Map<string, ReturnType<typeof tally>>()
    d.set(r.feature, add(d.get(r.feature) ?? tally(), r))
    dayFeature.set(String(r.date), d)
  }
  const activeByDay = new Map(activeDayRows.map((r) => [String(r.date), n(r.users)]))
  const byDayFeature = byDay.map((d) => ({
    date: d.date,
    activeUsers: activeByDay.get(d.date) ?? 0,
    features: Object.fromEntries(
      [...(dayFeature.get(d.date) ?? new Map()).entries()].map(([f, v]) => [f, { calls: v.calls, costUsd: v.estimatedCostUsd }]),
    ) as Record<string, { calls: number; costUsd: number }>,
  }))

  // ── Feature detail: how many people use it, how often, how deep ───────────
  const featureUsers = new Map<string, Set<string>>()
  const userFeature = new Map<string, Map<string, ReturnType<typeof tally>>>()
  for (const r of userFeatureRows) {
    const set = featureUsers.get(r.feature) ?? new Set<string>()
    set.add(r.userId)
    featureUsers.set(r.feature, set)
    const m = userFeature.get(r.userId) ?? new Map<string, ReturnType<typeof tally>>()
    m.set(r.feature, add(m.get(r.feature) ?? tally(), r))
    userFeature.set(r.userId, m)
  }
  const featureDetail = byFeature.map((f) => {
    const users = featureUsers.get(f.feature)?.size ?? 0
    return {
      feature: f.feature,
      users,
      callsPerUser: users ? f.calls / users : 0,
      costPerUser: users ? f.estimatedCostUsd / users : 0,
      avgCostPerCall: f.calls ? f.estimatedCostUsd / f.calls : 0,
      avgTokensPerCall: f.calls ? Math.round((f.promptTokens + f.completionTokens) / f.calls) : 0,
      cacheHitPct: f.promptTokens ? Math.round((f.cachedTokens / f.promptTokens) * 100) : 0,
    }
  })

  // ── Per-user: activity days + feature mix ─────────────────────────────────
  const userDays = new Map<string, Map<string, ReturnType<typeof tally>>>()
  for (const r of userDayRows) {
    const m = userDays.get(r.userId) ?? new Map<string, ReturnType<typeof tally>>()
    m.set(String(r.date), add(m.get(String(r.date)) ?? tally(), r))
    userDays.set(r.userId, m)
  }
  const userActivity = [...userMap.values()]
    .map((u) => {
      const days = userDays.get(u.userId) ?? new Map<string, ReturnType<typeof tally>>()
      const dates = [...days.keys()].sort()
      const peak = [...days.entries()].sort((a, b) => b[1].estimatedCostUsd - a[1].estimatedCostUsd)[0]
      const mix = [...(userFeature.get(u.userId) ?? new Map<string, ReturnType<typeof tally>>()).entries()]
        .map(([feature, v]) => ({ feature, calls: v.calls, costUsd: v.estimatedCostUsd }))
        .sort((a, b) => b.costUsd - a.costUsd)
      return {
        userId: u.userId,
        email: u.email,
        name: u.name,
        activeDays: dates.length,
        lastActive: dates[dates.length - 1] ?? null,
        peakDay: peak ? { date: peak[0], costUsd: peak[1].estimatedCostUsd, calls: peak[1].calls } : null,
        avgCostPerActiveDay: dates.length ? u.estimatedCostUsd / dates.length : 0,
        costUsd: u.estimatedCostUsd,
        calls: u.calls,
        features: mix,
      }
    })
    .sort((a, b) => b.costUsd - a.costUsd)

  // ── Limits in force ────────────────────────────────────────────────────────
  const limits = limitUseRows.map(({ lim, rows }) => {
    const used = rows.map((r) => n(r.used))
    return {
      key: lim.key,
      limit: lim.limit,
      windowSeconds: lim.windowSeconds,
      usersActive: rows.length,
      usersAtLimit: used.filter((u) => u >= lim.limit).length,
      peakUsed: used.length ? Math.max(...used) : 0,
    }
  })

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
    filters: { hideDev, hideAdmin },
    summary,
    byModel,
    byFeature,
    byDay,
    byDayFeature,
    featureDetail,
    userActivity,
    limits,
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
