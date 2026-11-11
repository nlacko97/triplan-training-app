<script setup lang="ts">
/**
 * "In your data" for the threshold articles: the owner's current FTP, run
 * threshold pace, CSS, LTHR and max HR, and when each last changed.
 * `show` highlights the one the article is about (or 'all').
 */
import type { ApiLearnThresholds } from '~~/shared/learn/yourData'
import { fmtDay } from './chart'

const props = withDefaults(defineProps<{ show?: 'ftp' | 'run' | 'css' | 'lthr' | 'all' }>(), { show: 'all' })
const emit = defineEmits<{ state: ['loading' | 'ready' | 'empty' | 'error'] }>()
const data = ref<ApiLearnThresholds | null>(null)

onMounted(async () => {
  emit('state', 'loading')
  try {
    data.value = await $fetch<ApiLearnThresholds>('/api/learn/data/thresholds')
    emit('state', rows.value.some((r) => r.value !== null && r.focus) ? 'ready' : 'empty')
  } catch {
    emit('state', 'error')
  }
})

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`
type Key = keyof ApiLearnThresholds['current']
const DEFS: Array<{ key: Key; label: string; group: string; fmt: (v: number) => string }> = [
  { key: 'ftpWatts', label: 'FTP', group: 'ftp', fmt: (v) => `${Math.round(v)} W` },
  { key: 'runThresholdSecPerKm', label: 'Run threshold pace', group: 'run', fmt: (v) => `${clock(v)} /km` },
  { key: 'swimCssSecPer100m', label: 'Swim CSS', group: 'css', fmt: (v) => `${clock(v)} /100m` },
  { key: 'lthrRun', label: 'Threshold HR, run', group: 'lthr', fmt: (v) => `${Math.round(v)} bpm` },
  { key: 'lthrBike', label: 'Threshold HR, bike', group: 'lthr', fmt: (v) => `${Math.round(v)} bpm` },
  { key: 'maxHr', label: 'Max HR', group: 'lthr', fmt: (v) => `${Math.round(v)} bpm` },
]
const rows = computed(() =>
  DEFS.map((d) => {
    const value = data.value?.current[d.key] ?? null
    const ch = data.value?.lastChange[d.key]
    return {
      ...d,
      value,
      focus: props.show === 'all' || props.show === d.group,
      change: ch ? `changed ${fmtDay(ch.date)} from ${d.fmt(ch.from)}` : null,
    }
  }).filter((r) => r.value !== null),
)
const focusRow = computed(() => rows.value.find((r) => r.focus) ?? null)
const sentence = computed(() => {
  const r = focusRow.value
  if (!r) return ''
  return `TriPlan currently uses ${r.label.charAt(0).toLowerCase() + r.label.slice(1)} ${r.fmt(r.value!)}${r.change ? ` (${r.change})` : ''}. Every zone and load number built on it moves when it changes.`
})
</script>

<template>
  <div v-if="rows.length">
    <p class="text-[15px] leading-relaxed text-ink">{{ sentence }}</p>
    <dl class="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
      <div v-for="r in rows" :key="r.key" class="min-w-0 rounded-card-tight border px-3 py-2.5" :class="r.focus ? 'border-ink/40' : 'border-line'">
        <dt class="text-[11px] font-mono uppercase tracking-mono text-mute">{{ r.label }}</dt>
        <dd class="mt-0.5 font-mono text-[16px] font-semibold text-ink tnum">{{ r.fmt(r.value!) }}</dd>
        <dd v-if="r.change" class="mt-0.5 truncate text-[11px] font-mono text-mute-2" :title="r.change">{{ r.change }}</dd>
      </div>
    </dl>
    <p class="mt-3 text-[12px] text-mute">
      Change them in <NuxtLink to="/settings/metrics" class="underline underline-offset-2 hover:text-ink">Settings · Metrics</NuxtLink>.
    </p>
  </div>
</template>
