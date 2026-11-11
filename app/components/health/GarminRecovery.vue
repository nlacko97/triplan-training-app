<script setup lang="ts">
/**
 * Garmin's own recovery read for the latest night plus a 14-night sleep-stage
 * strip: stages, sleep score vs Garmin's sleep need, HRV against Garmin's
 * personal balanced band, Body Battery and stress. Data from the direct
 * Garmin Connect sync (garmin_daily); hidden when Garmin isn't connected.
 */
import type { GarminDay } from '~~/shared/types/garmin'
import { formatDuration } from '~/composables/useFormat'

const api = useApi()
const { data, status } = useAsyncData('garmin-days-14', () => api<{ connected: boolean; days: GarminDay[] }>('/api/garmin/days', { query: { days: 14 } }), {
  server: false,
})
// 'idle' during SSR counts as loading (hydration-safe).
const loading = computed(() => status.value === 'idle' || status.value === 'pending')

const nights = computed(() => (data.value?.days ?? []).filter((d) => d.sleep?.durationSec))
const hoverIdx = ref<number | null>(null)
const night = computed(() => {
  const n = nights.value
  return n.length ? (n[hoverIdx.value ?? n.length - 1] ?? null) : null
})
const day = computed(() => {
  const all = data.value?.days ?? []
  return night.value ? (all.find((d) => d.date === night.value!.date) ?? null) : (all[all.length - 1] ?? null)
})
const maxSleep = computed(() => Math.max(1, ...nights.value.map((d) => d.sleep!.durationSec ?? 0)))

const STAGES = [
  // Deep and light share a hue at different strengths so they separate in both themes.
  { key: 'deepSec', label: 'Deep', color: 'rgb(var(--c-zone-2))' },
  { key: 'lightSec', label: 'Light', color: 'rgb(var(--c-zone-2) / 0.4)' },
  { key: 'remSec', label: 'REM', color: 'rgb(var(--c-zone-7))' },
  { key: 'awakeSec', label: 'Awake', color: 'rgb(var(--c-warn))' },
] as const

function stageParts(d: GarminDay) {
  const s = d.sleep
  if (!s) return []
  const total = STAGES.reduce((sum, st) => sum + (s[st.key] ?? 0), 0) || 1
  return STAGES.map((st) => ({ ...st, sec: s[st.key] ?? 0, pct: ((s[st.key] ?? 0) / total) * 100 }))
}

const hrvTone = computed(() => {
  const st = day.value?.hrv?.status
  return st === 'BALANCED' ? 'positive' : st === 'LOW' || st === 'POOR' ? 'warn' : st === 'UNBALANCED' ? 'warn' : 'mute'
})
/** Last night's HRV placed on a 0–100 % track spanning Garmin's band ±20 %. */
const hrvTrack = computed(() => {
  const h = day.value?.hrv
  if (!h?.lastNightAvg || !h.baselineLow || !h.baselineHigh) return null
  const lo = h.baselineLow * 0.8
  const hi = h.baselineHigh * 1.2
  const pos = (v: number) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100))
  return { bandStart: pos(h.baselineLow), bandEnd: pos(h.baselineHigh), value: pos(h.lastNightAvg) }
})

const fmtSec = (s: number | null | undefined) => (s && s > 0 ? formatDuration(s) : '—')
const titleCase = (s: string | null | undefined) => (s ? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ') : '')
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'narrow' })
const dateLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })
</script>

<template>
  <UiCard v-if="loading && !data" padding="p-5 md:p-6">
    <UiMonoLabel>Garmin recovery</UiMonoLabel>
    <div class="h-[180px] mt-4 rounded-card-tight bg-line/40 animate-pulse" />
  </UiCard>

  <UiCard v-else-if="nights.length && night && day" padding="p-5 md:p-6">
    <div class="flex items-start justify-between gap-3 mb-4 flex-wrap">
      <UiMonoLabel>Garmin recovery · {{ hoverIdx === null ? 'last night' : dateLabel(night.date) }}</UiMonoLabel>
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Night of {{ dateLabel(night.date) }}</span>
    </div>

    <!-- Tiles -->
    <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
      <div class="card-tight p-4">
        <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-1"><MetricTerm k="sleep-score">Sleep</MetricTerm></div>
        <div class="font-display font-bold text-[22px] leading-none tabular-nums">{{ fmtSec(night.sleep!.durationSec) }}</div>
        <div class="text-[11px] font-mono text-mute-2 mt-2">
          <template v-if="night.sleep!.score">Score {{ night.sleep!.score }} · {{ titleCase(night.sleep!.scoreQualifier) }}</template>
          <template v-if="night.sleep!.needMin"><br />Need {{ fmtSec(night.sleep!.needMin * 60) }}</template>
        </div>
      </div>
      <div class="card-tight p-4">
        <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-1"><MetricTerm k="hrv">HRV</MetricTerm></div>
        <div class="font-display font-bold text-[22px] leading-none tabular-nums">
          {{ day.hrv?.lastNightAvg ?? '—' }}<span v-if="day.hrv?.lastNightAvg" class="text-[12px] font-mono text-mute ml-1">ms</span>
        </div>
        <div v-if="hrvTrack" class="relative h-1.5 rounded-full bg-line mt-3" :aria-label="`Balanced range ${day.hrv!.baselineLow}–${day.hrv!.baselineHigh} ms`">
          <div class="absolute inset-y-0 rounded-full bg-positive/40" :style="{ left: `${hrvTrack.bandStart}%`, width: `${hrvTrack.bandEnd - hrvTrack.bandStart}%` }" />
          <div class="absolute -top-[3px] w-[3px] h-3 rounded-full bg-ink" :style="{ left: `calc(${hrvTrack.value}% - 1.5px)` }" />
        </div>
        <div class="text-[11px] font-mono mt-2" :class="hrvTone === 'warn' ? 'text-warn' : hrvTone === 'positive' ? 'text-positive' : 'text-mute-2'">
          {{ titleCase(day.hrv?.status) || 'No reading' }}<span v-if="day.hrv?.baselineLow" class="text-mute-2"> · band {{ day.hrv.baselineLow }}–{{ day.hrv.baselineHigh }}</span>
        </div>
      </div>
      <div class="card-tight p-4">
        <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-1"><MetricTerm k="body-battery">Body Battery</MetricTerm></div>
        <div class="font-display font-bold text-[22px] leading-none tabular-nums">{{ day.bodyBattery?.max ?? '—' }}</div>
        <div class="text-[11px] font-mono text-mute-2 mt-2">
          <template v-if="day.bodyBattery">+{{ day.bodyBattery.charged ?? 0 }} / −{{ day.bodyBattery.drained ?? 0 }} today</template>
          <template v-else>No data</template>
        </div>
      </div>
      <div class="card-tight p-4">
        <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-1"><MetricTerm k="stress">Stress</MetricTerm></div>
        <div class="font-display font-bold text-[22px] leading-none tabular-nums">{{ day.stress?.avg ?? '—' }}</div>
        <div class="text-[11px] font-mono text-mute-2 mt-2">
          <template v-if="day.stress">
            <template v-if="day.stress.qualifier">{{ titleCase(day.stress.qualifier) }} · </template>{{ day.stress.highPct ?? 0 }}% high
          </template>
          <template v-else>No data</template>
        </div>
      </div>
    </div>

    <!-- Stages of the selected night -->
    <div class="flex h-3 rounded-full overflow-hidden mb-2" role="img" :aria-label="stageParts(night).map((p) => `${p.label} ${fmtSec(p.sec)}`).join(', ')">
      <div v-for="p in stageParts(night)" :key="p.key" :style="{ width: `${p.pct}%`, background: p.color }" />
    </div>
    <div class="flex flex-wrap gap-x-4 gap-y-1 mb-5 text-[11px] font-mono text-mute">
      <span v-for="p in stageParts(night)" :key="p.key" class="inline-flex items-center gap-1.5">
        <span class="w-2 h-2 rounded-sm" :style="{ background: p.color }" />{{ p.label }} {{ fmtSec(p.sec) }}
      </span>
    </div>

    <!-- 14 nights -->
    <div class="flex items-end gap-[5px] h-[84px]" @mouseleave="hoverIdx = null">
      <button
        v-for="(d, i) in nights"
        :key="d.date"
        type="button"
        class="flex-1 h-full flex flex-col justify-end items-stretch gap-1 group"
        :aria-label="`${dateLabel(d.date)}: ${fmtSec(d.sleep!.durationSec)}`"
        @mouseenter="hoverIdx = i"
        @focus="hoverIdx = i"
        @click="hoverIdx = i"
      >
        <div
          class="w-full flex flex-col-reverse rounded-[3px] overflow-hidden transition-opacity"
          :class="hoverIdx === null ? (i === nights.length - 1 ? '' : 'opacity-70') : hoverIdx === i ? '' : 'opacity-40'"
          :style="{ height: `${((d.sleep!.durationSec ?? 0) / maxSleep) * 64}px` }"
        >
          <div v-for="p in stageParts(d)" :key="p.key" :style="{ height: `${p.pct}%`, background: p.color }" />
        </div>
        <span class="text-[10px] font-mono text-mute-2 text-center">{{ dayLabel(d.date) }}</span>
      </button>
    </div>
  </UiCard>
</template>
