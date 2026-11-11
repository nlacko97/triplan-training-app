<script setup lang="ts">
/**
 * "In your data" for Readiness: today's score taken apart into its three
 * parts, each with its weight and where it sits against the owner's normal.
 */
import type { ApiLearnReadiness } from '~~/shared/learn/yourData'
import { READINESS_WEIGHTS, readinessState } from '~~/shared/readiness'

const emit = defineEmits<{ state: ['loading' | 'ready' | 'empty' | 'error'] }>()
const data = ref<ApiLearnReadiness | null>(null)

onMounted(async () => {
  emit('state', 'loading')
  try {
    data.value = await $fetch<ApiLearnReadiness>('/api/learn/data/readiness')
    emit('state', data.value.detail ? 'ready' : 'empty')
  } catch {
    emit('state', 'error')
  }
})

const d = computed(() => data.value?.detail ?? null)
const state = computed(() => readinessState(d.value?.score ?? null))
const STATUS = { below: 'below your normal', above: 'above your normal', normal: 'inside your normal', unknown: 'not enough history yet' } as const
const parts = computed(() => {
  const x = d.value
  if (!x) return []
  const c = x.components
  const hours = c.sleep.sleepDurationSec ? (c.sleep.sleepDurationSec / 3600).toFixed(1) : null
  return [
    { label: 'HRV', weight: READINESS_WEIGHTS.hrv, sub: c.hrv.subscore, text: c.hrv.rollingMean !== null ? `7-day ${Math.round(c.hrv.rollingMean)} ms, ${STATUS[c.hrv.status]}` : 'no readings' },
    { label: 'Resting HR', weight: READINESS_WEIGHTS.restingHr, sub: c.restingHr.subscore, text: c.restingHr.rollingMean !== null ? `7-day ${Math.round(c.restingHr.rollingMean)} bpm, ${STATUS[c.restingHr.status]}` : 'no readings' },
    { label: 'Sleep', weight: READINESS_WEIGHTS.sleep, sub: c.sleep.subscore, text: c.sleep.sleepScore !== null ? `score ${Math.round(c.sleep.sleepScore)}` : hours ? `${hours} h` : 'no data' },
  ]
})
const sentence = computed(() => {
  const x = d.value
  if (!x || x.score === null) return ''
  const stale = x.isStale ? ` (from ${x.daysStale === 1 ? "yesterday's" : `${x.daysStale}-day-old`} data)` : ''
  return `Today you read ${x.score}${stale}: ${state.value.label.toLowerCase()}. Here is what built that number.`
})
</script>

<template>
  <div v-if="d && d.score !== null">
    <p class="text-[15px] leading-relaxed text-ink">{{ sentence }}</p>
    <ul class="mt-4 space-y-3">
      <li v-for="p in parts" :key="p.label">
        <div class="flex items-baseline justify-between gap-3 text-[12.5px]">
          <span class="font-semibold text-ink">{{ p.label }} <span class="font-mono text-[11px] font-normal text-mute">· {{ Math.round(p.weight * 100) }}%</span></span>
          <span class="truncate font-mono text-[11.5px] text-ink-2 tnum">{{ p.text }}</span>
        </div>
        <div class="mt-1 h-2 overflow-hidden rounded-full bg-line" role="img" :aria-label="`${p.label}: ${p.sub === null ? 'not scored' : `${Math.round(p.sub * 100)} of 100`}`">
          <div class="h-full rounded-full" :style="{ width: `${Math.round((p.sub ?? 0) * 100)}%`, background: state.color }" />
        </div>
      </li>
    </ul>
    <p class="mt-3 text-[12px] text-mute">Bars show each part's score out of 100 before weighting; 65 means "on your baseline".</p>
  </div>
</template>
