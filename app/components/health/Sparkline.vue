<script setup lang="ts">
/**
 * Tiny inline trend line. Used in the wellness tile grid. Renders a smooth
 * area path under a stroke; null points are skipped, but the line continues
 * across them.
 */

const props = defineProps<{
  values: (number | null)[]
  color?: string
  height?: number
  invert?: boolean // when true, lower-is-better — flip the gradient up
}>()

const stroke = computed(() => props.color ?? 'var(--ink)')
const H = computed(() => props.height ?? 44)
const W = 200

const chart = computed(() => {
  const clean = props.values
    .map((v, i) => (v === null ? null : { v, i }))
    .filter((p): p is { v: number; i: number } => p !== null)
  if (clean.length < 2) return null
  const min = Math.min(...clean.map((p) => p.v))
  const max = Math.max(...clean.map((p) => p.v))
  const range = max - min || 1
  const total = props.values.length
  const points = clean.map((p) => ({
    x: total === 1 ? W / 2 : (p.i / (total - 1)) * W,
    y: H.value - 4 - ((p.v - min) / range) * (H.value - 8),
  }))
  // Smoothed path via Catmull-Rom-ish quadratics
  let d = `M${points[0]!.x},${points[0]!.y}`
  for (let i = 1; i < points.length; i++) {
    const mid = { x: (points[i - 1]!.x + points[i]!.x) / 2, y: (points[i - 1]!.y + points[i]!.y) / 2 }
    d += ` Q${points[i - 1]!.x},${points[i - 1]!.y} ${mid.x},${mid.y}`
  }
  d += ` T${points[points.length - 1]!.x},${points[points.length - 1]!.y}`
  const area = `${d} L${points[points.length - 1]!.x},${H.value} L${points[0]!.x},${H.value} Z`
  const last = points[points.length - 1]!
  return { d, area, last }
})

const gradId = computed(() => `spark-${Math.random().toString(36).slice(2, 8)}`)
</script>

<template>
  <svg
    v-if="chart"
    :viewBox="`0 0 ${W} ${H}`"
    class="w-full h-auto"
    preserveAspectRatio="none"
  >
    <defs>
      <linearGradient :id="gradId" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" :stop-color="stroke" stop-opacity="0.18" />
        <stop offset="100%" :stop-color="stroke" stop-opacity="0" />
      </linearGradient>
    </defs>
    <path :d="chart.area" :fill="`url(#${gradId})`" />
    <path :d="chart.d" fill="none" :stroke="stroke" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    <circle :cx="chart.last.x" :cy="chart.last.y" r="2.5" :fill="stroke" />
  </svg>
  <div v-else class="h-full flex items-center justify-center">
    <span class="text-[11px] font-mono text-mute-2">no data</span>
  </div>
</template>
