<script setup lang="ts">
definePageMeta({ middleware: ['auth', 'admin'] })

const api = useApi()
const days = ref<7 | 30 | 90>(30)
const hideDev = ref(false)
const hideAdmin = ref(false)
const loading = ref(false)
const error = ref<string | null>(null)

type DayRow = {
  date: string
  calls: number
  promptTokens: number
  completionTokens: number
  estimatedCostUsd: number
}
type ModelRow = { model: string; calls: number; promptTokens: number; completionTokens: number; estimatedCostUsd: number }
type FeatureRow = { feature: string; calls: number; promptTokens: number; completionTokens: number; estimatedCostUsd: number }
type UserRow = {
  userId: string; email: string; name: string
  calls: number; promptTokens: number; completionTokens: number
  totalTokens: number; estimatedCostUsd: number
}
type BudgetUser = { userId: string; email: string; name: string; spentUsd: number; calls: number; exempt: boolean; overBudget: boolean }
type CoachTurnRow = {
  model: string; turns: number; avgPromptTokens: number; avgCompletionTokens: number; cacheHitPct: number; avgCostUsd: number
}
type DayFeatureRow = { date: string; activeUsers: number; features: Record<string, { calls: number; costUsd: number }> }
type FeatureDetail = {
  feature: string; users: number; callsPerUser: number; costPerUser: number
  avgCostPerCall: number; avgTokensPerCall: number; cacheHitPct: number
}
type UserActivity = {
  userId: string; email: string; name: string; activeDays: number; lastActive: string | null
  peakDay: { date: string; costUsd: number; calls: number } | null
  avgCostPerActiveDay: number; costUsd: number; calls: number
  features: { feature: string; calls: number; costUsd: number }[]
}
type LimitRow = { key: string; limit: number; windowSeconds: number; usersActive: number; usersAtLimit: number; peakUsed: number }
type UsageData = {
  period: { days: number; from: string; to: string }
  summary: {
    estimatedCostUsd: number
    totalPromptTokens: number
    totalCompletionTokens: number
    totalTokens: number
    totalCalls: number
    uniqueUsers: number
  }
  byModel: ModelRow[]
  byFeature: FeatureRow[]
  byDay: DayRow[]
  byDayFeature: DayFeatureRow[]
  featureDetail: FeatureDetail[]
  userActivity: UserActivity[]
  limits: LimitRow[]
  topUsers: UserRow[]
  budget: { monthlyUsd: number; monthStart: string; chatModel: string; fallbackModel: string; users: BudgetUser[] }
  coachTurns: CoachTurnRow[]
}

const data = usePageCache<UsageData | null>('admin:aiUsage', () => null)

async function load() {
  loading.value = true
  error.value = null
  try {
    data.value = await api<UsageData>('/api/admin/ai-usage', { query: { days: days.value, hideDev: hideDev.value ? 1 : 0, hideAdmin: hideAdmin.value ? 1 : 0 } })
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load usage data.'
  } finally {
    loading.value = false
  }
}
// Never awaited: the page shows at once and fills in.
load()
watch([days, hideDev, hideAdmin], () => load())

// ── Formatters ───────────────────────────────────────────────────────────────
const fmt = new Intl.NumberFormat('en-US')
function fmtTokens(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`
  return String(n)
}
function fmtCost(usd: number) {
  if (usd === 0) return '$0.0000'
  if (usd < 0.01) return `$${usd.toFixed(5)}`
  if (usd < 1) return `$${usd.toFixed(4)}`
  return `$${usd.toFixed(2)}`
}
function fmtFeature(f: string) {
  const labels: Record<string, string> = {
    plan: 'Plan generation',
    plan_outline: 'Plan outline',
    plan_sessions: 'Plan sessions',
    coach: 'AI coach (old one-shot)',
    coach_chat: 'Coach chat',
    coach_debrief: 'Activity debriefs',
    insights: 'Insights',
    week_fill: 'Week fill (rolling plan)',
    season_wrapped: 'Season Wrapped',
    coach_eval: 'Coach eval (dev script)',
  }
  return labels[f] ?? f
}
function fmtDate(iso: string) {
  const [, m, d] = iso.split('-')
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  return `${months[Number(m) - 1]} ${Number(d)}`
}

const LIMIT_LABELS: Record<string, string> = {
  coach_message: 'Coach chat messages',
  plan_generation: 'Plan generations',
  plan_generation_weekly: 'Plan generations (weekly)',
  week_fill: 'Week fills (rolling plan)',
  manual_sync: 'Manual syncs (intervals / Garmin)',
  friend_request: 'Friend requests',
  friend_search: 'Friend searches',
  friend_invite: 'Friend invites',
}
function fmtWindow(sec: number) {
  if (sec >= 7 * 86400) return 'week'
  if (sec >= 86400) return 'day'
  if (sec >= 3600) return 'hour'
  return `${sec}s`
}

// Stable colour per feature for the stacked chart (tokens only).
const FEATURE_COLORS = ['var(--ink-2)', 'var(--sport-swim)', 'var(--positive)', 'var(--warn)', 'var(--sport-strength)', 'var(--sport-climbing)', 'var(--mute)']
const featureOrder = computed(() => (data.value?.byFeature ?? []).map((f) => f.feature))
function featureColor(f: string) {
  const i = featureOrder.value.indexOf(f)
  return FEATURE_COLORS[(i < 0 ? FEATURE_COLORS.length - 1 : i) % FEATURE_COLORS.length]
}
const stackMax = computed(() => Math.max(...(data.value?.byDayFeature ?? []).map((d) => Object.values(d.features).reduce((a, v) => a + v.costUsd, 0)), 0.000001))
function stackSegs(d: DayFeatureRow) {
  return featureOrder.value
    .filter((f) => (d.features[f]?.costUsd ?? 0) > 0)
    .map((f) => ({ feature: f, h: Math.max(1, Math.round((d.features[f]!.costUsd / stackMax.value) * CHART_H)) }))
}
const showDayTable = ref(false)
const dayRowsDesc = computed(() => [...(data.value?.byDayFeature ?? [])].reverse().filter((d) => Object.keys(d.features).length))
const expandedUser = ref<string | null>(null)

// ── Chart ────────────────────────────────────────────────────────────────────
const CHART_H = 96

const chartData = computed(() => data.value?.byDay ?? [])
const maxCost = computed(() => Math.max(...chartData.value.map((d) => d.estimatedCostUsd), 0.000001))
function barH(d: DayRow) {
  if (maxCost.value <= 0) return 2
  return Math.max(2, Math.round((d.estimatedCostUsd / maxCost.value) * CHART_H))
}

// ── x-axis labels: show first of month + first/last ──────────────────────────
const axisLabels = computed(() => {
  const cd = chartData.value
  if (!cd.length) return []
  const labels: { idx: number; label: string }[] = []
  const seen = new Set<string>()
  cd.forEach((d, i) => {
    const day = d.date.slice(8, 10)
    const month = d.date.slice(5, 7)
    const key = `${month}`
    if (day === '01' && !seen.has(key)) {
      seen.add(key)
      labels.push({ idx: i, label: fmtDate(d.date) })
    }
  })
  if (labels.length === 0 || labels[0]!.idx > 2) {
    labels.unshift({ idx: 0, label: fmtDate(cd[0]!.date) })
  }
  return labels
})

// Daily-cost chart hover readout.
const hoverDay = ref<number | null>(null)
function fmtDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}
function dayLabel(d: { date: string; estimatedCostUsd: number; calls: number }): string {
  return `${fmtDay(d.date)}: ${fmtCost(d.estimatedCostUsd)}, ${d.calls} call${d.calls !== 1 ? 's' : ''}`
}
/** Keep the tooltip inside the card: anchor left / centre / right by position. */
function tipStyle(i: number): Record<string, string> {
  const n = chartData.value.length
  const pct = ((i + 0.5) / n) * 100
  if (pct < 15) return { left: `${pct}%`, transform: 'translateX(-12px)' }
  if (pct > 85) return { right: `${100 - pct}%`, transform: 'translateX(12px)' }
  return { left: `${pct}%`, transform: 'translateX(-50%)' }
}
</script>

<template>
  <div class="pt-6 pb-12 space-y-8">

    <!-- Header -->
    <div class="flex items-start justify-between gap-4">
      <div>
        <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-1">Admin</div>
        <h1 class="font-display font-bold text-3xl">AI Usage</h1>
      </div>
      <!-- Range selector -->
      <div class="flex items-center gap-1 p-1 rounded-card-tight border border-line bg-card">
        <button
          v-for="opt in [7, 30, 90] as const"
          :key="opt"
          class="px-3 py-1.5 text-[12px] font-mono rounded-[10px] transition"
          :class="days === opt ? 'bg-ink text-card' : 'text-mute hover:text-ink'"
          @click="days = opt"
        >
          {{ opt }}d
        </button>
      </div>
    </div>

    <!-- Filters -->
    <div class="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px]">
      <label class="inline-flex items-center gap-2 cursor-pointer select-none">
        <input v-model="hideDev" type="checkbox" class="accent-[var(--accent)]">
        Hide dev spend <span class="text-mute font-mono text-[11px]">(coach eval runs)</span>
      </label>
      <label class="inline-flex items-center gap-2 cursor-pointer select-none">
        <input v-model="hideAdmin" type="checkbox" class="accent-[var(--accent)]">
        Hide admin accounts
      </label>
      <span v-if="hideDev || hideAdmin" class="text-mute font-mono text-[11px]">Filter applies to everything except "Spend this month vs budget".</span>
    </div>

    <!-- Error -->
    <div v-if="error" class="card-tight p-4 text-warn text-sm">{{ error }}</div>

    <!-- Loading skeleton -->
    <template v-if="loading && !data">
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        <UiSkeleton v-for="i in 4" :key="i" class="h-20" />
      </div>
    </template>

    <template v-else-if="data">

      <!-- Summary tiles -->
      <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <UiStatTile
          label="Est. cost"
          :value="fmtCost(data.summary.estimatedCostUsd)"
          :delta="`${days}d window`"
          delta-tone="mute"
        />
        <UiStatTile
          label="Total tokens"
          :value="fmtTokens(data.summary.totalTokens)"
          :delta="`↓${fmtTokens(data.summary.totalPromptTokens)} in · ↑${fmtTokens(data.summary.totalCompletionTokens)} out`"
          delta-tone="mute"
        />
        <UiStatTile
          label="API calls"
          :value="fmt.format(data.summary.totalCalls)"
        />
        <UiStatTile
          label="Active users"
          :value="fmt.format(data.summary.uniqueUsers)"
        />
        <UiStatTile
          label="Avg cost / call"
          :value="data.summary.totalCalls > 0 ? fmtCost(data.summary.estimatedCostUsd / data.summary.totalCalls) : '$—'"
        />
        <UiStatTile
          label="Avg tokens / call"
          :value="data.summary.totalCalls > 0 ? fmtTokens(Math.round(data.summary.totalTokens / data.summary.totalCalls)) : '—'"
        />
      </div>

      <!-- Daily cost chart -->
      <div class="card p-5">
        <div class="flex items-center justify-between mb-4">
          <div class="text-[11px] uppercase tracking-mono font-mono text-mute">Daily cost (USD)</div>
          <div class="text-[11px] font-mono text-mute">
            peak {{ fmtCost(maxCost) }}
          </div>
        </div>

        <div v-if="chartData.every(d => d.estimatedCostUsd === 0)" class="h-16 flex items-center justify-center text-[12px] text-mute">
          No AI calls in this period
        </div>
        <div v-else>
          <!-- Bars: each column is a full-height hover target, so empty days show their value too. -->
          <div class="relative flex items-end gap-px" :style="{ height: CHART_H + 'px' }" @mouseleave="hoverDay = null">
            <div
              v-for="(d, i) in chartData"
              :key="d.date"
              class="flex-1 min-w-0 h-full flex items-end cursor-default"
              :aria-label="dayLabel(d)"
              @mouseenter="hoverDay = i"
              @click="hoverDay = i"
            >
              <div
                class="w-full bg-accent rounded-t-[2px] transition-opacity"
                :class="hoverDay !== null && hoverDay !== i ? 'opacity-40' : ''"
                :style="{ height: barH(d) + 'px' }"
              />
            </div>
            <div
              v-if="hoverDay !== null && chartData[hoverDay]"
              class="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-[8px] border border-line bg-surface px-2.5 py-1.5 text-[11px] font-mono text-ink shadow-sm"
              :style="tipStyle(hoverDay)"
            >
              <div class="text-mute">{{ fmtDay(chartData[hoverDay]!.date) }}</div>
              <div class="text-[13px] font-semibold tnum">{{ fmtCost(chartData[hoverDay]!.estimatedCostUsd) }}</div>
              <div class="text-mute-2 tnum">
                {{ fmt.format(chartData[hoverDay]!.calls) }} call{{ chartData[hoverDay]!.calls !== 1 ? 's' : '' }} ·
                {{ fmtTokens(chartData[hoverDay]!.promptTokens + chartData[hoverDay]!.completionTokens) }} tokens
              </div>
            </div>
          </div>
          <!-- X-axis labels -->
          <div class="relative mt-1 h-4">
            <span
              v-for="lbl in axisLabels"
              :key="lbl.idx"
              class="absolute text-[11px] font-mono text-mute-2 -translate-x-1/2"
              :style="{ left: `${(lbl.idx / (chartData.length - 1 || 1)) * 100}%` }"
            >
              {{ lbl.label }}
            </span>
          </div>
        </div>
      </div>

      <!-- Daily cost by feature (stacked) -->
      <div class="card p-5">
        <div class="flex items-center justify-between mb-4 gap-3 flex-wrap">
          <div class="text-[11px] uppercase tracking-mono font-mono text-mute">Daily cost by feature</div>
          <div class="flex flex-wrap gap-x-3 gap-y-1">
            <span v-for="f in featureOrder" :key="f" class="inline-flex items-center gap-1.5 text-[11px] text-mute">
              <span class="w-2 h-2 rounded-[2px]" :style="{ background: featureColor(f) }" />{{ fmtFeature(f) }}
            </span>
          </div>
        </div>
        <div class="flex items-end gap-px" :style="{ height: CHART_H + 'px' }">
          <div
            v-for="d in data.byDayFeature"
            :key="d.date"
            class="flex-1 min-w-0 h-full flex flex-col-reverse justify-start"
            :title="`${fmtDay(d.date)} · ${d.activeUsers} active user${d.activeUsers !== 1 ? 's' : ''}`"
          >
            <div v-for="seg in stackSegs(d)" :key="seg.feature" :style="{ height: seg.h + 'px', background: featureColor(seg.feature) }" />
          </div>
        </div>
        <div class="flex items-end gap-px mt-1.5" aria-label="Active users per day">
          <div
            v-for="d in data.byDayFeature"
            :key="d.date"
            class="flex-1 min-w-0 text-center text-[9px] font-mono text-mute-2 tabular-nums"
          >{{ d.activeUsers || '' }}</div>
        </div>
        <div class="text-[10px] font-mono text-mute-2 mt-1">Numbers under the bars: distinct users who triggered AI that day (UTC).</div>

        <button class="mt-4 text-[12px] text-mute hover:text-ink underline underline-offset-2" @click="showDayTable = !showDayTable">
          {{ showDayTable ? 'Hide' : 'Show' }} day-by-day table
        </button>
        <div v-if="showDayTable" class="overflow-x-auto -mx-1 mt-3">
          <table class="w-full text-[12px] min-w-[520px]">
            <thead>
              <tr class="text-left text-mute font-mono text-[11px] uppercase tracking-mono border-b border-line">
                <th class="pb-2 font-normal">Day</th>
                <th class="pb-2 font-normal text-right">Users</th>
                <th class="pb-2 font-normal text-right">Calls</th>
                <th class="pb-2 font-normal text-right">Cost</th>
                <th class="pb-2 font-normal pl-4">By feature (calls)</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="d in dayRowsDesc" :key="d.date" class="border-b border-line/60 last:border-0">
                <td class="py-2 font-mono text-[11px] pr-3">{{ fmtDay(d.date) }}</td>
                <td class="py-2 text-right font-mono tabular-nums">{{ d.activeUsers }}</td>
                <td class="py-2 text-right font-mono tabular-nums">{{ Object.values(d.features).reduce((a, v) => a + v.calls, 0) }}</td>
                <td class="py-2 text-right font-mono tabular-nums font-medium">{{ fmtCost(Object.values(d.features).reduce((a, v) => a + v.costUsd, 0)) }}</td>
                <td class="py-2 pl-4 text-[11px] text-mute">
                  <span v-for="(v, f) in d.features" :key="f" class="inline-flex items-center gap-1 mr-3">
                    <span class="w-1.5 h-1.5 rounded-full" :style="{ background: featureColor(String(f)) }" />{{ fmtFeature(String(f)) }} {{ v.calls }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Feature depth -->
      <div class="card p-5">
        <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-4">How each feature is used</div>
        <div v-if="!data.featureDetail.length" class="text-[12px] text-mute">No data</div>
        <div v-else class="overflow-x-auto -mx-1">
          <table class="w-full text-[12px] min-w-[560px]">
            <thead>
              <tr class="text-left text-mute font-mono text-[11px] uppercase tracking-mono border-b border-line">
                <th class="pb-2 font-normal">Feature</th>
                <th class="pb-2 font-normal text-right">Users</th>
                <th class="pb-2 font-normal text-right">Calls / user</th>
                <th class="pb-2 font-normal text-right">$ / user</th>
                <th class="pb-2 font-normal text-right">$ / call</th>
                <th class="pb-2 font-normal text-right">Tokens / call</th>
                <th class="pb-2 font-normal text-right">Cached</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in data.featureDetail" :key="r.feature" class="border-b border-line/60 last:border-0">
                <td class="py-2.5 pr-3">
                  <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-[2px]" :style="{ background: featureColor(r.feature) }" />{{ fmtFeature(r.feature) }}</span>
                </td>
                <td class="py-2.5 text-right font-mono tabular-nums">{{ r.users }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums">{{ r.callsPerUser.toFixed(1) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums">{{ fmtCost(r.costPerUser) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums">{{ fmtCost(r.avgCostPerCall) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ fmtTokens(r.avgTokensPerCall) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ r.cacheHitPct }}%</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Two-column tables on desktop -->
      <div class="grid md:grid-cols-2 gap-6">

        <!-- By model -->
        <div class="card p-5 min-w-0 overflow-x-auto">
          <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-4">By model</div>
          <div v-if="!data.byModel.length" class="text-[12px] text-mute">No data</div>
          <table v-else class="w-full text-[12px]">
            <thead>
              <tr class="text-left text-mute font-mono text-[11px] uppercase tracking-mono border-b border-line">
                <th class="pb-2 font-normal">Model</th>
                <th class="pb-2 font-normal text-right">Calls</th>
                <th class="pb-2 font-normal text-right">Input</th>
                <th class="pb-2 font-normal text-right">Output</th>
                <th class="pb-2 font-normal text-right">Cost</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in data.byModel"
                :key="row.model"
                class="border-b border-line/60 last:border-0"
              >
                <td class="py-2.5 font-mono text-[11px] pr-3">{{ row.model }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums">{{ fmt.format(row.calls) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ fmtTokens(row.promptTokens) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ fmtTokens(row.completionTokens) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums font-medium">{{ fmtCost(row.estimatedCostUsd) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- By feature -->
        <div class="card p-5 min-w-0 overflow-x-auto">
          <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-4">By feature</div>
          <div v-if="!data.byFeature.length" class="text-[12px] text-mute">No data</div>
          <table v-else class="w-full text-[12px]">
            <thead>
              <tr class="text-left text-mute font-mono text-[11px] uppercase tracking-mono border-b border-line">
                <th class="pb-2 font-normal">Feature</th>
                <th class="pb-2 font-normal text-right">Calls</th>
                <th class="pb-2 font-normal text-right">Tokens</th>
                <th class="pb-2 font-normal text-right">Cost</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in data.byFeature"
                :key="row.feature"
                class="border-b border-line/60 last:border-0"
              >
                <td class="py-2.5 pr-3">
                  <span class="inline-flex items-center gap-1.5">
                    <span
                      class="w-1.5 h-1.5 rounded-full flex-none"
                      :class="row.feature.startsWith('coach') ? 'bg-ink-2' : 'bg-accent'"
                    />
                    {{ fmtFeature(row.feature) }}
                  </span>
                </td>
                <td class="py-2.5 text-right font-mono tabular-nums">{{ fmt.format(row.calls) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums text-mute">
                  {{ fmtTokens(row.promptTokens + row.completionTokens) }}
                </td>
                <td class="py-2.5 text-right font-mono tabular-nums font-medium">{{ fmtCost(row.estimatedCostUsd) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Budget + coach turns -->
      <div class="grid md:grid-cols-2 gap-6">
        <div class="card p-5 min-w-0">
          <div class="flex items-center justify-between mb-4 gap-3">
            <div class="text-[11px] uppercase tracking-mono font-mono text-mute">Spend this month vs budget</div>
            <div class="text-[11px] font-mono text-mute shrink-0">{{ fmtCost(data.budget.monthlyUsd) }} / athlete</div>
          </div>
          <div v-if="!data.budget.users.length" class="text-[12px] text-mute">No AI calls since {{ data.budget.monthStart }}.</div>
          <ul v-else class="space-y-3">
            <li v-for="u in data.budget.users" :key="u.userId" class="text-[12px]">
              <div class="flex items-baseline justify-between gap-3 mb-1">
                <span class="truncate min-w-0">{{ u.name || u.email }}</span>
                <span class="font-mono tabular-nums shrink-0" :class="u.overBudget ? 'text-danger' : ''">
                  {{ fmtCost(u.spentUsd) }}<span v-if="u.exempt" class="text-mute"> · admin, no cap</span><span v-else-if="u.overBudget"> · on {{ data.budget.fallbackModel }}</span>
                </span>
              </div>
              <div class="h-1.5 rounded-full bg-line overflow-hidden">
                <div
                  class="h-full rounded-full"
                  :class="u.overBudget ? 'bg-danger' : 'bg-accent'"
                  :style="{ width: `${Math.min(100, (u.spentUsd / data.budget.monthlyUsd) * 100)}%` }"
                />
              </div>
            </li>
          </ul>
          <p class="text-[11px] font-mono text-mute-2 mt-4 leading-relaxed">
            Chat runs on {{ data.budget.chatModel }}; over budget it falls back to {{ data.budget.fallbackModel }} and debriefs keep their facts but skip the written summary.
          </p>
        </div>

        <div class="card p-5 min-w-0">
          <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-4">Coach chat turns ({{ days }}d)</div>
          <div v-if="!data.coachTurns.length" class="text-[12px] text-mute">No coach turns in this period.</div>
          <div v-else class="overflow-x-auto -mx-1">
            <table class="w-full text-[12px] min-w-[360px]">
              <thead>
                <tr class="text-left text-mute font-mono text-[11px] uppercase tracking-mono border-b border-line">
                  <th class="pb-2 font-normal">Model</th>
                  <th class="pb-2 font-normal text-right">Turns</th>
                  <th class="pb-2 font-normal text-right">In / turn</th>
                  <th class="pb-2 font-normal text-right">Cached</th>
                  <th class="pb-2 font-normal text-right">Out / turn</th>
                  <th class="pb-2 font-normal text-right">$ / turn</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in data.coachTurns" :key="r.model" class="border-b border-line/60 last:border-0">
                  <td class="py-2.5 font-mono text-[11px] pr-3">{{ r.model }}</td>
                  <td class="py-2.5 text-right font-mono tabular-nums">{{ fmt.format(r.turns) }}</td>
                  <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ fmtTokens(r.avgPromptTokens) }}</td>
                  <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ r.cacheHitPct }}%</td>
                  <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ fmtTokens(r.avgCompletionTokens) }}</td>
                  <td class="py-2.5 text-right font-mono tabular-nums font-medium">{{ fmtCost(r.avgCostUsd) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Top users -->
      <div class="card p-5">
        <div class="flex items-center justify-between mb-4">
          <div class="text-[11px] uppercase tracking-mono font-mono text-mute">Top users by cost</div>
          <div class="text-[11px] font-mono text-mute">{{ data.period.from }} → {{ data.period.to }}</div>
        </div>
        <div v-if="!data.topUsers.length" class="text-[12px] text-mute py-2">No users with AI activity in this period.</div>
        <div v-else class="overflow-x-auto -mx-1">
          <table class="w-full text-[12px] min-w-[480px]">
            <thead>
              <tr class="text-left text-mute font-mono text-[11px] uppercase tracking-mono border-b border-line">
                <th class="pb-2 font-normal">User</th>
                <th class="pb-2 font-normal text-right">Calls</th>
                <th class="pb-2 font-normal text-right">Input</th>
                <th class="pb-2 font-normal text-right">Output</th>
                <th class="pb-2 font-normal text-right">Total tokens</th>
                <th class="pb-2 font-normal text-right">Est. cost</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="u in data.topUsers"
                :key="u.userId"
                class="border-b border-line/60 last:border-0 hover:bg-accent-soft/30 transition-colors"
              >
                <td class="py-2.5 pr-4">
                  <div class="font-medium truncate max-w-[180px]">{{ u.name || '—' }}</div>
                  <div class="text-[11px] text-mute font-mono truncate max-w-[180px]">{{ u.email }}</div>
                </td>
                <td class="py-2.5 text-right font-mono tabular-nums">{{ fmt.format(u.calls) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums text-mute">
                  {{ fmtTokens(u.promptTokens) }}
                </td>
                <td class="py-2.5 text-right font-mono tabular-nums text-mute">
                  {{ fmtTokens(u.completionTokens) }}
                </td>
                <td class="py-2.5 text-right font-mono tabular-nums">{{ fmtTokens(u.totalTokens) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums font-medium">{{ fmtCost(u.estimatedCostUsd) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Per-user activity -->
      <div class="card p-5">
        <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-4">Per-user activity and feature mix</div>
        <div v-if="!data.userActivity.length" class="text-[12px] text-mute py-2">No users with AI activity in this period.</div>
        <div v-else class="overflow-x-auto -mx-1">
          <table class="w-full text-[12px] min-w-[620px]">
            <thead>
              <tr class="text-left text-mute font-mono text-[11px] uppercase tracking-mono border-b border-line">
                <th class="pb-2 font-normal">User</th>
                <th class="pb-2 font-normal text-right">Active days</th>
                <th class="pb-2 font-normal text-right">Last active</th>
                <th class="pb-2 font-normal text-right">$ / active day</th>
                <th class="pb-2 font-normal text-right">Peak day</th>
                <th class="pb-2 font-normal text-right">Total</th>
                <th class="pb-2 font-normal pl-4 w-[160px]">Mix (by cost)</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="u in data.userActivity" :key="u.userId">
                <tr class="border-b border-line/60 cursor-pointer hover:bg-accent-soft/30 transition-colors" @click="expandedUser = expandedUser === u.userId ? null : u.userId">
                  <td class="py-2.5 pr-4">
                    <div class="font-medium truncate max-w-[160px]">{{ u.name || '—' }}</div>
                    <div class="text-[11px] text-mute font-mono truncate max-w-[160px]">{{ u.email }}</div>
                  </td>
                  <td class="py-2.5 text-right font-mono tabular-nums">{{ u.activeDays }} / {{ days }}</td>
                  <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ u.lastActive ? fmtDate(u.lastActive) : '—' }}</td>
                  <td class="py-2.5 text-right font-mono tabular-nums">{{ fmtCost(u.avgCostPerActiveDay) }}</td>
                  <td class="py-2.5 text-right font-mono tabular-nums text-mute">
                    <template v-if="u.peakDay">{{ fmtCost(u.peakDay.costUsd) }} · {{ fmtDate(u.peakDay.date) }}</template>
                  </td>
                  <td class="py-2.5 text-right font-mono tabular-nums font-medium">{{ fmtCost(u.costUsd) }}</td>
                  <td class="py-2.5 pl-4">
                    <div class="flex h-2 rounded-full overflow-hidden bg-line">
                      <div
                        v-for="f in u.features"
                        :key="f.feature"
                        :style="{ width: `${u.costUsd > 0 ? (f.costUsd / u.costUsd) * 100 : 0}%`, background: featureColor(f.feature) }"
                        :title="`${fmtFeature(f.feature)}: ${fmtCost(f.costUsd)}`"
                      />
                    </div>
                  </td>
                </tr>
                <tr v-if="expandedUser === u.userId" class="border-b border-line/60">
                  <td colspan="7" class="py-3 pl-2 text-[11px] text-mute">
                    <span v-for="f in u.features" :key="f.feature" class="inline-flex items-center gap-1.5 mr-4">
                      <span class="w-2 h-2 rounded-[2px]" :style="{ background: featureColor(f.feature) }" />
                      {{ fmtFeature(f.feature) }}: {{ f.calls }} call{{ f.calls !== 1 ? 's' : '' }} · {{ fmtCost(f.costUsd) }}
                    </span>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Limits in force -->
      <div class="card p-5">
        <div class="flex items-center justify-between mb-4 gap-3">
          <div class="text-[11px] uppercase tracking-mono font-mono text-mute">Limits in force (per athlete)</div>
          <div class="text-[11px] font-mono text-mute">admins exempt</div>
        </div>
        <div class="overflow-x-auto -mx-1">
          <table class="w-full text-[12px] min-w-[480px]">
            <thead>
              <tr class="text-left text-mute font-mono text-[11px] uppercase tracking-mono border-b border-line">
                <th class="pb-2 font-normal">Action</th>
                <th class="pb-2 font-normal text-right">Limit</th>
                <th class="pb-2 font-normal text-right">Users using it now</th>
                <th class="pb-2 font-normal text-right">Peak used</th>
                <th class="pb-2 font-normal text-right">At limit</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in data.limits" :key="l.key" class="border-b border-line/60">
                <td class="py-2.5 pr-3">{{ LIMIT_LABELS[l.key] ?? l.key }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums">{{ l.limit }} / {{ fmtWindow(l.windowSeconds) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ l.usersActive }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ l.peakUsed }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums" :class="l.usersAtLimit ? 'text-danger font-medium' : 'text-mute'">{{ l.usersAtLimit }}</td>
              </tr>
              <tr>
                <td class="py-2.5 pr-3">AI spend (all features)</td>
                <td class="py-2.5 text-right font-mono tabular-nums">{{ fmtCost(data.budget.monthlyUsd) }} / month</td>
                <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ data.budget.users.filter((u) => !u.exempt).length }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums text-mute">{{ fmtCost(Math.max(0, ...data.budget.users.filter((u) => !u.exempt).map((u) => u.spentUsd))) }}</td>
                <td class="py-2.5 text-right font-mono tabular-nums" :class="data.budget.users.some((u) => u.overBudget) ? 'text-danger font-medium' : 'text-mute'">{{ data.budget.users.filter((u) => u.overBudget).length }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="text-[11px] font-mono text-mute-2 mt-3 leading-relaxed">
          "Users using it now" counts non-admins with events inside the limit's current window. Hitting a rate limit returns 429; the spend budget never blocks, it switches chat to {{ data.budget.fallbackModel }}.
        </p>
      </div>

      <!-- Pricing footnote -->
      <p class="text-[11px] font-mono text-mute-2 text-center">
        Costs are OpenAI list prices stored per call, with the cached-input discount (e.g. gpt-5.4-mini $0.75 in /
        $0.075 cached / $4.50 out per 1M tokens). Unpriced models count as $0. Actual billing may differ.
      </p>

    </template>
  </div>
</template>
