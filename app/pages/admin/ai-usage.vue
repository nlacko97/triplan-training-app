<script setup lang="ts">
definePageMeta({ middleware: ['auth', 'admin'] })

const api = useApi()
const days = ref<7 | 30 | 90>(30)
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
  topUsers: UserRow[]
  budget: { monthlyUsd: number; monthStart: string; chatModel: string; fallbackModel: string; users: BudgetUser[] }
  coachTurns: CoachTurnRow[]
}

const data = ref<UsageData | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    data.value = await api<UsageData>('/api/admin/ai-usage', { query: { days: days.value } })
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load usage data.'
  } finally {
    loading.value = false
  }
}
await load()
watch(days, () => load())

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
  }
  return labels[f] ?? f
}
function fmtDate(iso: string) {
  const [, m, d] = iso.split('-')
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  return `${months[Number(m) - 1]} ${Number(d)}`
}

// ── Chart ────────────────────────────────────────────────────────────────────
const CHART_H = 64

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

    <!-- Error -->
    <div v-if="error" class="card-tight p-4 text-warn text-sm">{{ error }}</div>

    <!-- Loading skeleton -->
    <template v-if="loading && !data">
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div v-for="i in 4" :key="i" class="card-tight p-4 h-20 animate-pulse bg-line" />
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
          <!-- Bars -->
          <div class="flex items-end gap-px" :style="{ height: CHART_H + 'px' }">
            <div
              v-for="d in chartData"
              :key="d.date"
              class="flex-1 min-w-0 bg-accent rounded-t-[2px] cursor-default transition-opacity hover:opacity-70"
              :style="{ height: barH(d) + 'px' }"
              :title="`${d.date}: ${fmtCost(d.estimatedCostUsd)} · ${fmt.format(d.calls)} call${d.calls !== 1 ? 's' : ''} · ${fmtTokens(d.promptTokens + d.completionTokens)} tokens`"
            />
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

      <!-- Two-column tables on desktop -->
      <div class="grid md:grid-cols-2 gap-6">

        <!-- By model -->
        <div class="card p-5">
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
        <div class="card p-5">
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
        <div class="card p-5">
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

        <div class="card p-5">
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

      <!-- Pricing footnote -->
      <p class="text-[11px] font-mono text-mute-2 text-center">
        Costs are OpenAI list prices stored per call, with the cached-input discount (e.g. gpt-5.4-mini $0.75 in /
        $0.075 cached / $4.50 out per 1M tokens). Unpriced models count as $0. Actual billing may differ.
      </p>

    </template>
  </div>
</template>
