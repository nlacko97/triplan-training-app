<script setup lang="ts">
/**
 * Health · Recovery: today's readiness hero and plan-aware directive, the
 * recovery prescription and the 30-day strip. Readiness comes from the shared
 * model (shared/readiness.ts): HRV/RHR 7-day mean vs a 60-day baseline. If
 * today's wellness hasn't synced the hero says so instead of presenting
 * yesterday's entry as today's. Trends and the daily log have their own pages.
 */
import { computeReadinessDetail, readinessHistory } from '~/composables/useReadiness'
import { formatDuration, formatRelativeDate, todayIso } from '~/composables/useFormat'

definePageMeta({ middleware: 'auth' })

const { history, plan, loading, error, syncStatus, problems, load } = useHealthData({ plan: true })
await load()
const gate = computed(() =>
  history.value.length > 0 ? null : error.value ? 'error' : syncStatus.value && !syncStatus.value.connected ? 'connect' : null,
)

const today = todayIso()

const readiness = computed(() => computeReadinessDetail(history.value, { today }))
const latest = computed(() => {
  const asOf = readiness.value.asOfDate
  return (asOf ? history.value.find((e) => e.date === asOf) : null) ?? history.value[history.value.length - 1] ?? null
})

const effectiveReadiness = computed(() => readiness.value.score)
const isStale = computed(() => readiness.value.isStale)

const MOOD_LABELS: Record<number, string> = { 1: 'great', 2: 'good', 3: 'OK', 4: 'grumpy' }
const moodLabel = computed(() => {
  const m = latest.value?.mood
  return typeof m === 'number' ? (MOOD_LABELS[Math.round(m)] ?? null) : null
})

/* ── What changed: the score is shown once (the ring); this says why it moved ── */
const readinessChange = computed(() => {
  const hist = readinessHistory(history.value, 8).filter((h) => h.score !== null)
  const now = hist[hist.length - 1]
  if (!now || now.score === null) return null
  const prev = hist[hist.length - 2]
  const parts: string[] = []
  if (prev && prev.score !== null) {
    const d = Math.round(now.score - prev.score)
    parts.push(d === 0 ? 'Same as yesterday' : `${d > 0 ? 'Up' : 'Down'} ${Math.abs(d)} since yesterday`)
  }
  const c = readiness.value.components
  const pct = (v: number | null) => (v === null ? null : Math.round(v))
  const h = pct(c.hrv.deltaPct)
  if (h !== null) parts.push(c.hrv.status === 'normal' ? `HRV within your normal range (${h > 0 ? '+' : ''}${h}%)` : `HRV ${Math.abs(h)}% ${h > 0 ? 'above' : 'below'} your baseline`)
  const r = c.restingHr
  if (r.rollingMean !== null && r.baselineMean !== null) {
    const d = Math.round((r.rollingMean - r.baselineMean) * 10) / 10
    parts.push(r.status === 'normal' ? 'resting HR normal' : `resting HR ${Math.abs(d)} bpm ${d > 0 ? 'higher' : 'lower'} than usual`)
  }
  if (c.sleep.sleepDurationSec) parts.push(`slept ${fmtSleep(c.sleep.sleepDurationSec)}`)
  if (!parts.length) return null
  const [first, ...rest] = parts
  return rest.length ? `${first}. ${rest.join(', ').replace(/^./, (x) => x.toUpperCase())}.` : `${first}.`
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

function fmtSleep(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '—'
  return formatDuration(seconds)
}
</script>

<template>
  <HealthShell
    eyebrow="Recovery"
    :title="[`How you're`, 'holding up.']"
    :loading="loading"
    :problems="problems"
    :gate="gate"
    @retry="load"
  >
   <div class="space-y-4">
    <!-- Readiness hero -->
    <UiCard class="card-raised" padding="p-5 md:p-6">
      <div class="flex flex-col md:flex-row items-center gap-6">
        <HealthReadinessRing :value="effectiveReadiness" :size="190" />

        <div class="flex-1 w-full">
          <div class="flex items-center gap-2 mb-2 flex-wrap">
            <UiMonoLabel>
              {{ readiness.asOfDate === today ? 'Today' : `Last entry · ${readiness.asOfDate ? formatRelativeDate(readiness.asOfDate) : '—'}` }}
            </UiMonoLabel>
            <span
              v-if="isStale"
              class="text-[11px] font-mono uppercase tracking-mono text-warn px-1.5 py-0.5 rounded-md bg-bg border border-warn/40"
              :title="`Today's wellness hasn't synced — showing ${readiness.asOfDate}`"
            >Stale · {{ readiness.daysStale }}d</span>
          </div>
          <h2 class="font-display font-bold text-[22px] mb-1 tracking-tight">
            {{ moodLabel ? `Feeling ${moodLabel}` : 'Daily vitals' }}
          </h2>
          <p v-if="readinessChange" class="text-[13px] text-ink-2 leading-snug mb-4" data-testid="readiness-change">{{ readinessChange }}</p>
          <div v-else class="mb-3" />
          <dl class="grid grid-cols-2 gap-x-6 gap-y-3">
            <div class="flex items-baseline justify-between border-b border-line/60 pb-2">
              <dt class="text-[11px] font-mono uppercase tracking-mono text-mute"><MetricTerm k="hrv">HRV</MetricTerm></dt>
              <dd class="font-display font-bold text-[18px] tnum">{{ latest?.hrvRmssd?.toFixed(0) ?? '—' }}<span v-if="latest?.hrvRmssd" class="text-[11px] font-mono text-mute-2 ml-1">ms</span></dd>
            </div>
            <div class="flex items-baseline justify-between border-b border-line/60 pb-2">
              <dt class="text-[11px] font-mono uppercase tracking-mono text-mute"><MetricTerm k="resting-hr">Resting HR</MetricTerm></dt>
              <dd class="font-display font-bold text-[18px] tnum">{{ latest?.restingHr ?? '—' }}<span v-if="latest?.restingHr" class="text-[11px] font-mono text-mute-2 ml-1">bpm</span></dd>
            </div>
            <div class="flex items-baseline justify-between border-b border-line/60 pb-2">
              <dt class="text-[11px] font-mono uppercase tracking-mono text-mute"><MetricTerm k="sleep-duration">Sleep</MetricTerm></dt>
              <dd class="font-display font-bold text-[18px] tnum">{{ fmtSleep(latest?.sleepDurationSec) }}</dd>
            </div>
            <div class="flex items-baseline justify-between border-b border-line/60 pb-2">
              <dt class="text-[11px] font-mono uppercase tracking-mono text-mute"><MetricTerm k="sleep-score">Sleep score</MetricTerm></dt>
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
   </div>
  </HealthShell>
</template>
