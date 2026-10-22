<script setup lang="ts">
/**
 * Horizontal "safe-band" meter — a segmented track with a marker showing where
 * a value sits relative to qualitative zones (e.g. ACWR detraining/optimal/
 * caution/high-risk, or a training ramp safe band). Pure SVG, theme tokens only.
 */
type Zone = { from: number; to: number; color: string; label?: string }

const props = withDefaults(
  defineProps<{
    value: number | null
    min: number
    max: number
    zones: Zone[]
    /** Optional tick values to label under the track. */
    ticks?: number[]
    unit?: string
  }>(),
  { ticks: () => [], unit: '' },
)

const W = 300
const H = 10
const R = H / 2

const frac = (v: number) => Math.max(0, Math.min(1, (v - props.min) / (props.max - props.min)))
const xOf = (v: number) => R + frac(v) * (W - 2 * R)

const markerX = computed(() => (props.value === null ? null : xOf(props.value)))
</script>

<template>
  <div>
    <svg :viewBox="`0 0 ${W} ${H}`" class="w-full h-auto overflow-visible" preserveAspectRatio="none">
      <!-- Track base -->
      <rect :x="0" :y="0" :width="W" :height="H" :rx="R" fill="var(--line)" />
      <!-- Zones -->
      <rect
        v-for="(z, i) in zones"
        :key="i"
        :x="xOf(z.from)"
        :y="0"
        :width="Math.max(0, xOf(z.to) - xOf(z.from))"
        :height="H"
        :fill="z.color"
        :opacity="0.9"
      />
      <!-- Marker -->
      <g v-if="markerX !== null">
        <line :x1="markerX" :x2="markerX" :y1="-4" :y2="H + 4" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round" />
        <circle :cx="markerX" :cy="H / 2" r="5.5" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" />
      </g>
    </svg>
    <div v-if="ticks.length" class="relative mt-1.5 h-3">
      <span
        v-for="t in ticks"
        :key="t"
        class="absolute -translate-x-1/2 text-[11px] font-mono text-mute-2 tnum"
        :style="{ left: `${frac(t) * 100}%` }"
      >
        {{ t }}{{ unit }}
      </span>
    </div>
  </div>
</template>
