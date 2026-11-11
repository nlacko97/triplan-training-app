<script setup lang="ts">
import { FORM_ZONE_TONE, formZone } from '~/utils/formZones'
/**
 * 7-day form (TSB) mini-projection above the week board.
 *
 * A simple EWMA (CTL 42d / ATL 7d) over the week's planned, intensity-weighted
 * load — see `projectFitness` in shared/planRules.ts. Seeded from the week's
 * starting CTL/ATL when the page knows them, else from 0 (then the absolute
 * numbers mean little, but the *shape* — where fatigue piles up — still does).
 *
 * While a card is being dragged the solid line + numbers show the projected
 * week and the dashed line keeps the current plan for comparison.
 */
import type { FitnessPoint } from '~~/shared/planRules'

const props = defineProps<{
  baseline: FitnessPoint[]
  preview: FitnessPoint[]
  /** True while a drag is hovering a target (preview ≠ baseline). */
  active: boolean
  seeded: boolean
}>()

const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const W = 700
const H = 36
const PAD = 4

const range = computed(() => {
  const all = [...props.baseline, ...props.preview].map((p) => p.tsb)
  const min = Math.min(-5, ...all)
  const max = Math.max(5, ...all)
  return { min, max }
})

function y(tsb: number): number {
  const { min, max } = range.value
  return PAD + (1 - (tsb - min) / (max - min)) * (H - PAD * 2)
}
function x(i: number): number {
  return (W / 7) * (i + 0.5)
}
function path(points: FitnessPoint[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.tsb).toFixed(1)}`).join(' ')
}

const zeroY = computed(() => y(0))

/** Form colour from the shared zones (shared/formZones.ts). */
const ZONE_CLASS = { positive: 'text-positive', ink: 'text-ink-2', warn: 'text-warn', danger: 'text-danger', mute: 'text-mute' } as const
function tone(tsb: number): string {
  return ZONE_CLASS[FORM_ZONE_TONE[formZone(tsb)]]
}

const cells = computed(() =>
  props.preview.map((p, i) => {
    const b = props.baseline[i]
    const delta = b ? Math.round((p.tsb - b.tsb) * 10) / 10 : 0
    return { label: DAY[i] ?? '', tsb: p.tsb, delta, atl: p.atl }
  }),
)
const changed = computed(() => props.active && cells.value.some((c) => Math.abs(c.delta) >= 0.1))
</script>

<template>
  <div class="rounded-card-tight border border-line bg-card/70 px-2 pt-1.5 pb-1" aria-hidden="true">
    <div class="flex items-baseline justify-between mb-0.5">
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute">
        Form (TSB) projection<span v-if="!seeded" class="text-mute-2"> · from 0</span>
      </span>
      <span class="text-[11px] font-mono text-mute-2">
        <template v-if="changed">— now · <span class="opacity-70">┄ plan</span></template>
        <template v-else>planned load · CTL 42d / ATL 7d</template>
      </span>
    </div>
    <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" class="w-full h-7 block overflow-visible">
      <line :x1="0" :x2="W" :y1="zeroY" :y2="zeroY" class="stroke-line" stroke-width="1" vector-effect="non-scaling-stroke" />
      <path
        v-if="changed"
        :d="path(baseline)"
        fill="none"
        class="stroke-mute-2"
        stroke-width="1.5"
        stroke-dasharray="4 3"
        vector-effect="non-scaling-stroke"
      />
      <path
        :d="path(preview)"
        fill="none"
        class="transition-[d] duration-200"
        :class="changed ? 'stroke-accent' : 'stroke-ink-2'"
        stroke-width="2"
        stroke-linejoin="round"
        vector-effect="non-scaling-stroke"
      />
    </svg>
    <div class="grid grid-cols-7 gap-2 min-w-0">
      <div v-for="c in cells" :key="c.label" class="text-center leading-none">
        <span class="text-[11px] font-mono tnum font-bold" :class="tone(c.tsb)">{{ c.tsb > 0 ? '+' : '' }}{{ Math.round(c.tsb) }}</span>
        <span
          v-if="changed && Math.abs(c.delta) >= 0.5"
          class="ml-0.5 text-[11px] font-mono tnum"
          :class="c.delta < 0 ? 'text-warn' : 'text-positive'"
        >{{ c.delta > 0 ? '+' : '' }}{{ Math.round(c.delta) }}</span>
      </div>
    </div>
  </div>
</template>
