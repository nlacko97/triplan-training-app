<script setup lang="ts">
/**
 * Compact recovery strip (14 or 30 days). One bar per day coloured by
 * readiness, warning dots on low days, and a hover detail readout.
 */
import type { ApiWellness } from '~~/shared/types/activity'
import { readinessHistory, readinessState } from '~/composables/useReadiness'
import { formatDuration } from '~/composables/useFormat'

/** Full wellness history, oldest → newest. Pass more than 14 days — each bar's
 *  score needs the 60-day baseline that precedes it. */
const props = defineProps<{ entries: ApiWellness[] }>()

const range = ref<14 | 30>(30)
const days = computed(() =>
  readinessHistory(props.entries, range.value).map(({ entry, score }) => ({
    entry,
    readiness: score,
    state: readinessState(score),
  })),
)

const hoverIdx = ref<number | null>(null)
/** A hovered day; with nothing hovered the readout summarises the range
 *  (today's score is already in the ring at the top of the page). */
const selected = computed(() => (hoverIdx.value === null ? null : days.value[hoverIdx.value] ?? null))
const summary = computed(() => {
  const scored = days.value.filter((d) => d.readiness !== null)
  if (!scored.length) return null
  const avg = Math.round(scored.reduce((a, d) => a + d.readiness!, 0) / scored.length)
  const low = scored.reduce((m, d) => (d.readiness! < m.readiness! ? d : m))
  const lowDays = scored.filter((d) => d.readiness! < 45).length
  return { avg, low, lowDays, n: scored.length }
})

function fmtSleep(s: number | null | undefined) {
  return s && s > 0 ? formatDuration(s) : '—'
}
function dayLabel(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'narrow' })
}
function isMonday(iso: string) {
  return new Date(`${iso}T00:00:00Z`).getUTCDay() === 1
}
function dayNum(iso: string) {
  return String(Number(iso.slice(8, 10)))
}
function dateLabel(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })
}
</script>

<template>
  <UiCard padding="p-5 md:p-6">
    <div class="flex items-start justify-between gap-3 mb-5 flex-wrap">
      <UiMonoLabel>Recovery · last {{ range }} days</UiMonoLabel>
      <div class="inline-flex rounded-full border border-line bg-bg p-0.5" role="radiogroup" aria-label="Range">
        <button
          v-for="r in ([14, 30] as const)"
          :key="r"
          type="button"
          role="radio"
          :aria-checked="range === r"
          class="px-3 py-1 rounded-full text-[11px] font-mono uppercase tracking-mono transition"
          :class="range === r ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          @click="range = r"
        >
          {{ r }}d
        </button>
      </div>
    </div>

    <div v-if="days.length" class="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-5 items-end">
      <!-- Bars -->
      <div class="flex items-end h-[88px]" :class="range === 30 ? 'gap-[3px]' : 'gap-[5px]'" @mouseleave="hoverIdx = null">
        <div
          v-for="(d, i) in days"
          :key="d.entry.date"
          class="flex-1 flex flex-col items-center justify-end gap-1.5 cursor-pointer group"
          @mouseenter="hoverIdx = i"
        >
          <span v-if="d.readiness !== null && d.readiness < 45" class="w-1.5 h-1.5 rounded-full bg-accent" />
          <span v-else class="w-1.5 h-1.5" />
          <div
            class="w-full rounded-[3px] transition-all"
            :style="{
              height: `${Math.max(6, ((d.readiness ?? 0) / 100) * 64)}px`,
              background: d.state.color,
              opacity: hoverIdx === null || hoverIdx === i ? 1 : 0.4,
            }"
          />
          <span class="h-3 text-[10px] leading-3 font-mono uppercase text-mute-2 whitespace-nowrap">{{ range === 14 ? dayLabel(d.entry.date) : (isMonday(d.entry.date) ? dayNum(d.entry.date) : '') }}</span>
        </div>
      </div>

      <!-- Detail readout -->
      <div v-if="!selected && summary" class="card-tight bg-bg/60 p-3 w-full sm:w-[150px] h-[152px] shrink-0 overflow-hidden">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Last {{ range }} days</div>
        <dl class="space-y-1 text-[11px] font-mono">
          <div class="flex justify-between"><dt class="text-mute">Average</dt><dd class="text-ink-2 tnum">{{ summary.avg }}</dd></div>
          <div class="flex justify-between"><dt class="text-mute">Lowest</dt><dd class="text-ink-2 tnum">{{ summary.low.readiness }} · {{ new Date(`${summary.low.entry.date}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }) }}</dd></div>
          <div class="flex justify-between"><dt class="text-mute">Low days</dt><dd class="text-ink-2 tnum">{{ summary.lowDays }}</dd></div>
        </dl>
        <p class="mt-2 text-[10.5px] font-mono text-mute-2">Hover a day for its numbers.</p>
      </div>
      <div v-else-if="selected" class="card-tight bg-bg/60 p-3 w-full sm:w-[150px] h-[152px] shrink-0 overflow-hidden">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">{{ dateLabel(selected.entry.date) }}</div>
        <div class="mb-2" :style="{ color: selected.state.color }">
          <div class="font-display font-extrabold text-[26px] leading-none tnum">{{ selected.readiness ?? '—' }}</div>
          <div class="text-[11px] font-mono truncate mt-0.5">{{ selected.state.label }}</div>
        </div>
        <dl class="space-y-1 text-[11px] font-mono">
          <div class="flex justify-between"><dt class="text-mute">HRV</dt><dd class="text-ink-2 tnum">{{ selected.entry.hrvRmssd?.toFixed(0) ?? '—' }}</dd></div>
          <div class="flex justify-between"><dt class="text-mute">RHR</dt><dd class="text-ink-2 tnum">{{ selected.entry.restingHr ?? '—' }}</dd></div>
          <div class="flex justify-between"><dt class="text-mute">Sleep</dt><dd class="text-ink-2 tnum">{{ fmtSleep(selected.entry.sleepDurationSec) }}</dd></div>
        </dl>
      </div>
    </div>
    <div v-if="!days.length" class="py-6 text-center text-[12px] font-mono uppercase tracking-mono text-mute-2">No recent entries</div>
  </UiCard>
</template>
