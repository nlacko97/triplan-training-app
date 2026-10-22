<script setup lang="ts">
/**
 * Compact 14-day recovery strip — replaces the oversized 28-day heat grid.
 * One bar per day coloured by readiness, warning dots on low days, and a hover
 * detail readout. Same information density, a fraction of the footprint.
 */
import type { ApiWellness } from '~~/shared/types/activity'
import { readinessHistory, readinessState } from '~/composables/useReadiness'
import { formatDuration } from '~/composables/useFormat'

/** Full wellness history, oldest → newest. Pass more than 14 days — each bar's
 *  score needs the 60-day baseline that precedes it. */
const props = defineProps<{ entries: ApiWellness[] }>()

const days = computed(() =>
  readinessHistory(props.entries, 14).map(({ entry, score }) => ({
    entry,
    readiness: score,
    state: readinessState(score),
  })),
)

const hoverIdx = ref<number | null>(null)
const selected = computed(() => {
  const d = days.value
  if (d.length === 0) return null
  return d[hoverIdx.value ?? d.length - 1] ?? null
})

function fmtSleep(s: number | null | undefined) {
  return s && s > 0 ? formatDuration(s) : '—'
}
function dayLabel(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'narrow' })
}
function dateLabel(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })
}
</script>

<template>
  <UiCard padding="p-5 md:p-6">
    <div class="flex items-start justify-between gap-3 mb-5 flex-wrap">
      <UiMonoLabel>Recovery · last 14 days</UiMonoLabel>
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Hover a day</span>
    </div>

    <div v-if="days.length" class="grid grid-cols-[1fr_auto] gap-5 items-end">
      <!-- Bars -->
      <div class="flex items-end gap-[5px] h-[88px]" @mouseleave="hoverIdx = null">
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
          <span class="text-[11px] font-mono uppercase text-mute-2">{{ dayLabel(d.entry.date) }}</span>
        </div>
      </div>

      <!-- Detail readout -->
      <div v-if="selected" class="card-tight bg-bg/60 p-3 w-[150px] shrink-0">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">{{ dateLabel(selected.entry.date) }}</div>
        <div class="flex items-baseline gap-1.5 mb-2">
          <span class="font-display font-extrabold text-[26px] leading-none tnum" :style="{ color: selected.state.color }">{{ selected.readiness ?? '—' }}</span>
          <span class="text-[11px] font-mono" :style="{ color: selected.state.color }">{{ selected.state.label }}</span>
        </div>
        <dl class="space-y-1 text-[11px] font-mono">
          <div class="flex justify-between"><dt class="text-mute">HRV</dt><dd class="text-ink-2 tnum">{{ selected.entry.hrvRmssd?.toFixed(0) ?? '—' }}</dd></div>
          <div class="flex justify-between"><dt class="text-mute">RHR</dt><dd class="text-ink-2 tnum">{{ selected.entry.restingHr ?? '—' }}</dd></div>
          <div class="flex justify-between"><dt class="text-mute">Sleep</dt><dd class="text-ink-2 tnum">{{ fmtSleep(selected.entry.sleepDurationSec) }}</dd></div>
        </dl>
      </div>
    </div>
    <div v-else class="py-6 text-center text-[12px] font-mono uppercase tracking-mono text-mute-2">No recent entries</div>
  </UiCard>
</template>
