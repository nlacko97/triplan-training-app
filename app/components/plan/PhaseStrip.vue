<script setup lang="ts">
import { PHASE_LABELS, type ApiPlanWeek, type PlanPhase } from '~~/shared/schemas/plan'

const props = defineProps<{
  weeks: ApiPlanWeek[]
}>()

const PHASE_HEX: Record<PlanPhase, string> = {
  base: 'var(--line)',
  build: 'var(--accent-soft)',
  peak: 'var(--ink)',
  taper: 'var(--mute-2)',
  race: 'var(--accent)',
  recovery: 'rgb(var(--c-positive-soft))',
}
const PHASE_TEXT: Record<PlanPhase, string> = {
  base: 'var(--ink)',
  build: 'var(--accent)',
  peak: 'var(--bg)',
  taper: 'var(--ink)',
  race: 'var(--bg)',
  recovery: 'var(--positive)',
}

// Collapse consecutive same-phase weeks into a single segment for the strip.
const segments = computed(() => {
  const out: Array<{ phase: PlanPhase; from: number; to: number }> = []
  for (const w of props.weeks) {
    const last = out[out.length - 1]
    if (last && last.phase === w.phase) {
      last.to = w.weekNumber
    } else {
      out.push({ phase: w.phase, from: w.weekNumber, to: w.weekNumber })
    }
  }
  return out
})
</script>

<template>
  <div class="overflow-x-auto -mx-1 px-1">
    <div class="flex gap-1 min-w-max">
      <div
        v-for="seg in segments"
        :key="`${seg.phase}-${seg.from}`"
        class="rounded-md px-2.5 py-2 text-[11px] font-mono uppercase tracking-mono whitespace-nowrap"
        :style="{ background: PHASE_HEX[seg.phase], color: PHASE_TEXT[seg.phase] }"
      >
        {{ PHASE_LABELS[seg.phase] }}
        <span class="opacity-70 ml-1">
          · wk {{ seg.from }}{{ seg.to !== seg.from ? `–${seg.to}` : '' }}
        </span>
      </div>
    </div>
  </div>
</template>
