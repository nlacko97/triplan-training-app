<script setup lang="ts">
/**
 * Big SVG arc showing today's readiness score (0-100). Arc fills along a 270°
 * sweep so the bottom looks open; the missing wedge points downward like a
 * coach's loupe.
 */
import { readinessState } from '~/composables/useReadiness'

const props = defineProps<{
  value: number | null
  size?: number
}>()

const size = computed(() => props.size ?? 220)
const radius = computed(() => size.value / 2 - 16)
const cx = computed(() => size.value / 2)
const cy = computed(() => size.value / 2)

// Sweep 270deg: from 135° to 405° (45°). Pad start at the left.
const TOTAL_SWEEP = 270
const START_ANGLE = 135

function polar(cxv: number, cyv: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180
  return { x: cxv + r * Math.cos(rad), y: cyv + r * Math.sin(rad) }
}

function arcPath(angleStart: number, angleEnd: number) {
  const start = polar(cx.value, cy.value, radius.value, angleStart)
  const end = polar(cx.value, cy.value, radius.value, angleEnd)
  const largeArc = angleEnd - angleStart > 180 ? 1 : 0
  return `M${start.x},${start.y} A${radius.value},${radius.value} 0 ${largeArc} 1 ${end.x},${end.y}`
}

const bgPath = computed(() => arcPath(START_ANGLE, START_ANGLE + TOTAL_SWEEP))

const filledPath = computed(() => {
  if (props.value === null) return ''
  const clamped = Math.max(0, Math.min(100, props.value))
  const sweep = (clamped / 100) * TOTAL_SWEEP
  if (sweep <= 0) return ''
  return arcPath(START_ANGLE, START_ANGLE + sweep)
})

// Same labels/colours as everywhere else readiness is shown (shared model).
const state = computed(() => readinessState(props.value === null ? null : Math.round(props.value)))
const stateColor = computed(() => state.value.color)
const stateLabel = computed(() => (props.value === null ? 'No data' : state.value.label))
</script>

<template>
  <div class="relative flex items-center justify-center">
    <svg
      :viewBox="`0 0 ${size} ${size}`"
      :width="size"
      :height="size"
      class="block"
    >
      <!-- Background arc -->
      <path
        :d="bgPath"
        fill="none"
        stroke="var(--line)"
        :stroke-width="14"
        stroke-linecap="round"
      />
      <!-- Filled arc -->
      <path
        v-if="filledPath"
        :d="filledPath"
        fill="none"
        :stroke="stateColor"
        :stroke-width="14"
        stroke-linecap="round"
        class="transition-all duration-700"
      />
    </svg>
    <div class="absolute inset-0 flex flex-col items-center justify-center">
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1"><MetricTerm k="readiness">Readiness</MetricTerm></div>
      <div
        class="font-display font-extrabold leading-none tracking-tight"
        :style="{ fontSize: `${size / 4}px`, color: stateColor }"
      >
        {{ value !== null ? Math.round(value) : '—' }}
      </div>
      <div
        class="text-[10px] leading-tight text-center text-balance font-mono uppercase tracking-wide mt-2 px-2"
        :style="{ color: stateColor, maxWidth: `${size * 0.62}px` }"
      >
        {{ stateLabel }}
      </div>
    </div>
  </div>
</template>
