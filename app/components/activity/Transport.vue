<script setup lang="ts">
/**
 * Replay transport for the analysis canvas: play/pause, speed, an accessible
 * scrubber (native range input), clock + distance, the lap under the cursor,
 * and the ghost gap. Presentational — the playhead lives in `usePlayhead`.
 *
 * Keyboard (page-wide while mounted, ignored in form fields):
 *   Space play/pause · ←/→ step (Shift ×6) · [ / ] previous / next lap
 */
import { REPLAY_SPEEDS, type ReplaySpeed } from '~/composables/usePlayhead'
import { fmtClock } from '~~/server/services/replay/analysis'

const props = defineProps<{
  playing: boolean
  speed: ReplaySpeed
  t: number | null
  duration: number
  distanceM: number | null
  lapStarts: number[]
  lapLabel: string | null
  ghost: { label: string; gapSeconds: number | null; gapMeters: number | null } | null
  /** Plain-language readout for screen readers. */
  srReadout: string
}>()

const emit = defineEmits<{ toggle: []; speed: [s: ReplaySpeed]; seek: [sec: number] }>()

const gap = computed(() => {
  const g = props.ghost
  if (!g || (g.gapSeconds === null && g.gapMeters === null)) return null
  const ahead = (g.gapSeconds ?? g.gapMeters ?? 0) >= 0
  const main = g.gapSeconds !== null ? `${ahead ? '+' : '−'}${fmtClock(Math.abs(g.gapSeconds))}` : `${ahead ? '+' : '−'}${Math.abs(Math.round(g.gapMeters ?? 0))} m`
  const sub = g.gapSeconds !== null && g.gapMeters !== null ? `${g.gapMeters >= 0 ? '+' : '−'}${Math.abs(Math.round(g.gapMeters))} m` : null
  return { main, sub, ahead }
})

function onRange(e: Event) {
  emit('seek', Number((e.target as HTMLInputElement).value))
}

function onKey(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  const el = e.target as HTMLElement | null
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
  if (e.key === ' ' && el && /^(BUTTON|A)$/.test(el.tagName)) return
  const t = props.t ?? 0
  const step = Math.max(5, props.speed) * (e.shiftKey ? 6 : 1)
  if (e.key === ' ' || e.code === 'Space') {
    e.preventDefault()
    emit('toggle')
  } else if (e.key === 'ArrowRight') {
    e.preventDefault()
    emit('seek', Math.min(props.duration, t + step))
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    emit('seek', Math.max(0, t - step))
  } else if (e.key === ']' && props.lapStarts.length) {
    const next = props.lapStarts.find((s) => s > t + 0.5)
    if (next !== undefined) emit('seek', next)
  } else if (e.key === '[' && props.lapStarts.length) {
    const prev = [...props.lapStarts].reverse().find((s) => s < t - 2)
    emit('seek', prev ?? 0)
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

const pct = computed(() => (props.t === null || props.duration <= 0 ? 0 : (props.t / props.duration) * 100))
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
    <button
      type="button"
      class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink text-bg transition hover:scale-105 active:scale-95"
      :aria-label="playing ? 'Pause replay' : 'Play replay'"
      @click="emit('toggle')"
    >
      <svg v-if="playing" viewBox="0 0 24 24" class="h-4 w-4" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
      <svg v-else viewBox="0 0 24 24" class="ml-0.5 h-4 w-4" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" /></svg>
    </button>

    <div class="flex shrink-0 rounded-full border border-line p-0.5" role="group" aria-label="Replay speed">
      <button
        v-for="s in REPLAY_SPEEDS"
        :key="s"
        type="button"
        class="rounded-full px-2 py-1 text-[11px] font-mono tnum transition"
        :class="speed === s ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
        :aria-pressed="speed === s"
        @click="emit('speed', s)"
      >
        {{ s }}×
      </button>
    </div>

    <div class="order-last basis-full sm:order-none sm:basis-auto sm:flex-1 min-w-0">
      <label class="sr-only" for="replay-scrub">Replay position</label>
      <input
        id="replay-scrub"
        type="range"
        class="tp-scrub w-full"
        min="0"
        :max="Math.max(1, Math.round(duration))"
        step="1"
        :value="Math.round(t ?? 0)"
        :aria-valuetext="`${fmtClock(t ?? 0)} of ${fmtClock(duration)}`"
        :style="{ '--p': `${pct}%` }"
        @input="onRange"
      >
    </div>

    <div class="flex min-w-0 items-baseline gap-2 font-mono tnum">
      <span class="text-[13px] font-semibold text-ink">{{ fmtClock(t ?? 0) }}</span>
      <span class="text-[11px] text-mute-2">/ {{ fmtClock(duration) }}</span>
      <span v-if="distanceM !== null" class="text-[11px] text-mute">{{ (distanceM / 1000).toFixed(2) }} km</span>
      <span v-if="lapLabel" class="hidden md:inline truncate text-[11px] uppercase tracking-mono text-mute-2">{{ lapLabel }}</span>
    </div>

    <div class="ml-auto flex min-w-0 items-center gap-2">
      <span v-if="gap" class="flex items-baseline gap-1 font-mono tnum" :class="gap.ahead ? 'text-positive' : 'text-danger'" :title="`Gap to ghost (${ghost?.label})`">
        <span class="text-[13px] font-bold">{{ gap.main }}</span>
        <span v-if="gap.sub" class="text-[11px] opacity-80">{{ gap.sub }}</span>
        <span class="sr-only">{{ gap.ahead ? 'ahead of' : 'behind' }} the ghost</span>
      </span>
      <slot name="ghost" />
    </div>

    <p class="sr-only" aria-live="polite">{{ srReadout }}</p>
  </div>
</template>

<style scoped>
.tp-scrub {
  appearance: none;
  -webkit-appearance: none;
  height: 22px;
  background: transparent;
  cursor: pointer;
}
.tp-scrub::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 9999px;
  background: linear-gradient(90deg, var(--ink) var(--p), var(--line) var(--p));
}
.tp-scrub::-moz-range-track {
  height: 4px;
  border-radius: 9999px;
  background: linear-gradient(90deg, var(--ink) var(--p), var(--line) var(--p));
}
.tp-scrub::-webkit-slider-thumb {
  -webkit-appearance: none;
  margin-top: -6px;
  width: 16px;
  height: 16px;
  border-radius: 9999px;
  background: var(--surface);
  border: 2px solid var(--ink);
}
.tp-scrub::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 9999px;
  background: var(--surface);
  border: 2px solid var(--ink);
}
</style>
