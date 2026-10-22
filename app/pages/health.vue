<script setup lang="ts">
/**
 * Health — recovery & wellness, in three layers:
 *   1. Today: readiness hero + plan-aware directive, recovery prescription,
 *      compact 14-day strip.
 *   2. Trends & insights: ranked computed insights (GET /api/wellness/insights),
 *      per-metric trend panels (7/30/90/365 d), HRV-vs-baseline and
 *      recovery-vs-load.
 *   3. Daily log: every day's record, expandable (GET /api/wellness/days).
 *
 * Readiness comes from the shared model (shared/readiness.ts via the
 * useReadiness composable): HRV/RHR 7-day rolling mean vs a 60-day baseline.
 * We always fetch enough history for that baseline; the range toggle only
 * filters what the trend tiles display. If today's wellness hasn't synced the
 * hero says so instead of presenting yesterday's entry as today's.
 */
import type { ApiWellness } from '~~/shared/types/activity'
import type { ApiPlan } from '~~/shared/schemas/plan'
import type { HealthInsightsResponse } from '~~/shared/health'
import {
  computeReadinessDetail,
  readinessHistory,
  READINESS_HISTORY_DAYS,
} from '~/composables/useReadiness'
import { formatDuration, formatRelativeDate, todayIso } from '~/composables/useFormat'

definePageMeta({ middleware: 'auth' })

type FormPoint = { date: string; atl: number | null; ctl: number | null; tsb: number | null; load: number }

/** Readiness baseline needed for the oldest day of the 35-day
 *  recovery-vs-load overlay and the 14-day strip. */
const FETCH_DAYS = READINESS_HISTORY_DAYS + 35

const api = useApi()
const history = ref<ApiWellness[]>([])
const form = ref<FormPoint[]>([])
const plan = ref<ApiPlan | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const formError = ref<string | null>(null)
const planError = ref<string | null>(null)
const insightsData = ref<HealthInsightsResponse | null>(null)
const insightsRange = ref('180')
const insightsError = ref<string | null>(null)

type SyncStatus = { connected: boolean }
const syncStatus = ref<SyncStatus | null>(null)
const syncStatusError = ref(false)

const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)

async function loadStatic() {
  const [statusRes, summaryRes, planRes] = await Promise.allSettled([
    api<SyncStatus>('/api/sync/intervals-icu/status'),
    api<{ form: FormPoint[] }>('/api/stats/summary', { query: { days: 90 } }),
    api<{ plan: ApiPlan | null }>('/api/plan/active'),
  ])
  if (statusRes.status === 'fulfilled') syncStatus.value = statusRes.value
  else syncStatusError.value = true
  if (summaryRes.status === 'fulfilled') {
    form.value = summaryRes.value.form
    formError.value = null
  } else {
    formError.value = errMsg(summaryRes.reason, 'Failed to load training load.')
  }
  if (planRes.status === 'fulfilled') {
    plan.value = planRes.value.plan
    planError.value = null
  } else {
    planError.value = errMsg(planRes.reason, 'Failed to load your plan.')
  }
}

async function load() {
  loading.value = true
  error.value = null
  try {
    const today = new Date()
    const from = new Date(today.getTime() - FETCH_DAYS * 24 * 60 * 60 * 1000)
    const iso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const data = await api<{ entries: ApiWellness[] }>('/api/wellness', {
      query: { from: iso(from), to: iso(today) },
    })
    history.value = data.entries.sort((a, b) => (a.date < b.date ? -1 : 1))
  } catch (e) {
    error.value = errMsg(e, 'Failed to load wellness data.')
  } finally {
    loading.value = false
  }
}

async function loadInsights() {
  try {
    insightsData.value = await api<HealthInsightsResponse>('/api/wellness/insights', { query: { range: insightsRange.value } })
    insightsError.value = null
  } catch (e) {
    insightsError.value = errMsg(e, 'Failed to compute insights.')
  }
}
watch(insightsRange, loadInsights)

async function retry() {
  await Promise.all([loadStatic(), load(), loadInsights()])
}

await Promise.all([loadStatic(), load(), loadInsights()])

const today = todayIso()

const readiness = computed(() => computeReadinessDetail(history.value, { today }))
const latest = computed(() => {
  const asOf = readiness.value.asOfDate
  return (asOf ? history.value.find((e) => e.date === asOf) : null) ?? history.value[history.value.length - 1] ?? null
})

const effectiveReadiness = computed(() => readiness.value.score)
const readinessSource = computed(() => readiness.value.source)
const isStale = computed(() => readiness.value.isStale)

const MOOD_LABELS: Record<number, string> = { 1: 'great', 2: 'good', 3: 'OK', 4: 'grumpy' }
const moodLabel = computed(() => {
  const m = latest.value?.mood
  return typeof m === 'number' ? (MOOD_LABELS[Math.round(m)] ?? null) : null
})

/* ── HRV 7-day rolling mean vs 60-day baseline (for the directive) ── */
const hrv = computed(() => readiness.value.components.hrv)
const hrvDeltaPct = computed<number | null>(() => hrv.value.deltaPct)

/* ── plan-aware daily directive ── */
const todaySession = computed(() => {
  if (!plan.value) return null
  return plan.value.sessions.find((s) => s.scheduledDate === today && s.type !== 'rest') ?? null
})
function isHard(s: NonNullable<typeof todaySession.value>): boolean {
  if (s.type === 'test') return true
  const zone = `${s.target?.zone ?? ''} ${s.target?.intervals ?? ''}`.toLowerCase()
  if (/z4|z5|vo2|threshold|tempo|sweet|anaerobic|race pace/.test(zone)) return true
  if (typeof s.target?.rpe === 'number' && s.target.rpe >= 7) return true
  return false
}
const directive = computed(() => {
  if (!plan.value) return null
  const r = effectiveReadiness.value
  const low = (r !== null && r < 50) || hrv.value.status === 'below'
  const s = todaySession.value
  const hrvNote =
    hrv.value.status === 'below' && hrvDeltaPct.value !== null
      ? ` (7-day HRV ${hrvDeltaPct.value.toFixed(0)}% vs 60-day baseline)`
      : ''
  const staleNote = isStale.value ? " Today's wellness hasn't synced yet, so this reads from your last entry." : ''
  if (!s) {
    if (isPlanFinished(plan.value.weeks, today)) {
      return { tone: 'mute' as const, text: 'Your plan has ended, so nothing is scheduled. Build the next block from the Plan page.', cta: false }
    }
    return { tone: 'mute' as const, text: 'Rest day on the plan — let recovery do its work.', cta: false }
  }
  const hard = isHard(s)
  if (low && hard) {
    return { tone: 'warn' as const, text: `Plan has “${s.title}” today, but recovery is down${hrvNote}. Consider keeping it Z2 — or ask the coach to swap the quality to tomorrow.${staleNote}`, cta: true }
  }
  if (low) {
    return { tone: 'warn' as const, text: `“${s.title}” is on the plan${hrvNote}. Keep easy work genuinely easy and protect tonight's sleep.${staleNote}`, cta: true }
  }
  if (hard) {
    return { tone: 'positive' as const, text: `Recovery's solid — green light for “${s.title}”. Commit to the hard intervals.${staleNote}`, cta: false }
  }
  return { tone: 'positive' as const, text: `“${s.title}” today — execute it as written.${staleNote}`, cta: false }
})
const directiveHex: Record<'mute' | 'warn' | 'positive', string> = {
  mute: 'var(--mute)',
  warn: 'var(--warn)',
  positive: 'var(--positive)',
}

/* ── recovery-vs-load rows ── */
const recoveryLoadRows = computed(() => {
  const atlByDate = new Map(form.value.map((f) => [f.date, f.atl]))
  return readinessHistory(history.value, 35).map(({ entry, score }) => ({
    date: entry.date,
    atl: atlByDate.get(entry.date) ?? null,
    readiness: score,
  }))
})

function fmtSleep(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '—'
  return formatDuration(seconds)
}
</script>

<template>
  <!-- Chrome label -->
  <div class="pt-3 pb-2 text-[11px] font-mono uppercase tracking-mono flex items-center justify-between text-mute-2">
    <span>TriPlan / Health</span>
    <span v-if="loading" class="flex items-center gap-1.5">
      <span class="w-1.5 h-1.5 rounded-full pulse bg-accent" />
      Loading
    </span>
  </div>

  <!-- Title + section nav -->
  <header class="pt-3 pb-5">
    <UiMonoLabel class="mb-1.5">Recovery & wellness</UiMonoLabel>
    <div class="flex items-end justify-between gap-4 flex-wrap">
      <h1 class="font-display font-extrabold text-[32px] md:text-[44px] leading-[0.92] tracking-tight">
        How you're<br />holding up.
      </h1>
      <nav class="flex gap-1.5" aria-label="Sections">
        <a v-for="l in ([['today', 'Today'], ['trends', 'Trends'], ['log', 'Daily log']] as const)" :key="l[0]" :href="`#${l[0]}`" class="px-3 py-1.5 rounded-full border border-line text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink hover:border-ink transition">{{ l[1] }}</a>
      </nav>
    </div>
  </header>

  <div
    v-if="error || formError || planError || syncStatusError || insightsError"
    class="card-tight px-4 py-3 mb-3 text-[12.5px] font-mono text-warn flex items-start justify-between gap-3"
    role="alert"
  >
    <ul class="space-y-0.5">
      <li v-if="error">Wellness: {{ error }}</li>
      <li v-if="formError">Training load: {{ formError }} — recovery-vs-load is unavailable.</li>
      <li v-if="planError">Plan: {{ planError }} — today's directive is unavailable.</li>
      <li v-if="insightsError">Insights: {{ insightsError }}</li>
      <li v-if="syncStatusError">Couldn't check your intervals.icu connection.</li>
    </ul>
    <button type="button" class="shrink-0 underline hover:text-ink" :disabled="loading" @click="retry">Retry</button>
  </div>

  <!-- Wellness failed to load: don't render blank cards -->
  <UiCard v-if="error && history.length === 0" class="mb-4" padding="p-6">
    <UiChipLabel tone="warn" dot class="mb-3">Couldn't load wellness</UiChipLabel>
    <p class="text-[13px] text-mute leading-relaxed">
      Readiness, HRV and recovery need your wellness history. Try again in a moment.
    </p>
  </UiCard>

  <!-- Not connected (Garmin-direct athletes have wellness without intervals.icu) -->
  <UiCard v-else-if="syncStatus && !syncStatus.connected && history.length === 0" class="mb-4 card-raised" padding="p-6">
    <UiChipLabel tone="accent" dot class="mb-3">Connect intervals.icu</UiChipLabel>
    <div class="font-display font-extrabold text-[26px] leading-tight tracking-tight mb-3">Bring your wellness data in.</div>
    <p class="text-[13px] text-mute leading-relaxed mb-5 max-w-md">
      HRV, resting heart rate, sleep — once you sync intervals.icu, this page becomes your morning coach.
    </p>
    <NuxtLink to="/settings/sync" class="inline-block px-5 py-3 rounded-card-tight bg-ink text-bg text-sm font-medium">Connect now →</NuxtLink>
  </UiCard>

  <div v-else class="space-y-10">
   <section id="today" class="space-y-4 scroll-mt-20">
    <UiMonoLabel>Today</UiMonoLabel>
    <!-- Readiness hero -->
    <UiCard class="card-raised" padding="p-5 md:p-6">
      <div class="flex flex-col md:flex-row items-center gap-6">
        <HealthReadinessRing :value="effectiveReadiness" :size="190" />

        <div class="flex-1 w-full">
          <div class="flex items-center gap-2 mb-2 flex-wrap">
            <UiMonoLabel>
              {{ readiness.asOfDate === today ? 'Today' : `Last entry · ${readiness.asOfDate ? formatRelativeDate(readiness.asOfDate) : '—'}` }}
            </UiMonoLabel>
            <span v-if="readinessSource === 'computed'" class="text-[11px] font-mono uppercase tracking-mono text-mute-2 px-1.5 py-0.5 rounded-md bg-bg border border-line/60">Est.</span>
            <span
              v-if="isStale"
              class="text-[11px] font-mono uppercase tracking-mono text-warn px-1.5 py-0.5 rounded-md bg-bg border border-warn/40"
              :title="`Today's wellness hasn't synced — showing ${readiness.asOfDate}`"
            >Stale · {{ readiness.daysStale }}d</span>
          </div>
          <h2 class="font-display font-bold text-[22px] mb-4 tracking-tight">
            {{ moodLabel ? `Feeling ${moodLabel}` : 'Daily vitals' }}
          </h2>
          <dl class="grid grid-cols-2 gap-x-6 gap-y-3">
            <div class="flex items-baseline justify-between border-b border-line/60 pb-2">
              <dt class="text-[11px] font-mono uppercase tracking-mono text-mute">HRV</dt>
              <dd class="font-display font-bold text-[18px] tnum">{{ latest?.hrvRmssd?.toFixed(0) ?? '—' }}<span v-if="latest?.hrvRmssd" class="text-[11px] font-mono text-mute-2 ml-1">ms</span></dd>
            </div>
            <div class="flex items-baseline justify-between border-b border-line/60 pb-2">
              <dt class="text-[11px] font-mono uppercase tracking-mono text-mute">Resting HR</dt>
              <dd class="font-display font-bold text-[18px] tnum">{{ latest?.restingHr ?? '—' }}<span v-if="latest?.restingHr" class="text-[11px] font-mono text-mute-2 ml-1">bpm</span></dd>
            </div>
            <div class="flex items-baseline justify-between border-b border-line/60 pb-2">
              <dt class="text-[11px] font-mono uppercase tracking-mono text-mute">Sleep</dt>
              <dd class="font-display font-bold text-[18px] tnum">{{ fmtSleep(latest?.sleepDurationSec) }}</dd>
            </div>
            <div class="flex items-baseline justify-between border-b border-line/60 pb-2">
              <dt class="text-[11px] font-mono uppercase tracking-mono text-mute">Sleep score</dt>
              <dd class="font-display font-bold text-[18px] tnum">{{ latest?.sleepScore?.toFixed(0) ?? '—' }}</dd>
            </div>
          </dl>
        </div>
      </div>

      <!-- Plan-aware directive -->
      <div
        v-if="directive"
        class="mt-5 rounded-card-tight border p-4 flex items-start gap-3"
        :style="{ borderColor: `color-mix(in srgb, ${directiveHex[directive.tone]} 25%, transparent)`, background: `color-mix(in srgb, ${directiveHex[directive.tone]} 5.5%, transparent)` }"
      >
        <span class="w-2 h-2 rounded-full mt-1.5 shrink-0" :style="{ background: directiveHex[directive.tone] }" />
        <div class="min-w-0 flex-1">
          <div class="text-[11px] font-mono uppercase tracking-mono mb-1" :style="{ color: directiveHex[directive.tone] }">Today's directive</div>
          <p class="text-[13px] text-ink-2 leading-snug">{{ directive.text }}</p>
          <div v-if="directive.cta" class="flex items-center gap-2 mt-2.5">
            <NuxtLink to="/coach" class="text-[11px] font-mono uppercase tracking-mono px-2.5 py-1 rounded-full bg-ink text-bg hover:bg-accent transition">Ask coach →</NuxtLink>
            <NuxtLink to="/plan" class="text-[11px] font-mono uppercase tracking-mono px-2.5 py-1 rounded-full border border-line text-mute hover:text-ink hover:border-ink transition">Open plan</NuxtLink>
          </div>
        </div>
      </div>
    </UiCard>

    <!-- Recovery prescription -->
    <HealthRecoveryAdvice :entry="latest" :detail="readiness" />

    <!-- Compact recovery strip -->
    <HealthRecoveryStrip :entries="history" />
    <HealthGarminRecovery />
   </section>

   <section id="trends" class="space-y-4 scroll-mt-20">
    <UiMonoLabel>Trends &amp; insights</UiMonoLabel>
    <HealthInsightList v-if="insightsData" v-model:range="insightsRange" :insights="insightsData.insights" />
    <HealthTrendPanel v-if="insightsData && insightsData.trends.length" :trends="insightsData.trends" />
    <!-- HRV baseline + recovery-vs-load -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <HealthHrvBaseline :entries="history" />
      <HealthRecoveryLoad :rows="recoveryLoadRows" />
    </div>
   </section>

   <div id="log" class="scroll-mt-20">
    <HealthDailyLog />
   </div>
  </div>
</template>
