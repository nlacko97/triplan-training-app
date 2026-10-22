<script setup lang="ts">
import type { CourseProfile } from '~~/server/services/predictor/types'
import { pace as fmtPace } from './format'

/**
 * Elevation profile with the target line over it: bike power (W) or run pace
 * (s/km, faster is higher). `series` is one point per segment (bike 200 m,
 * run 1 km) as [midpoint metres, target].
 */
const props = defineProps<{
  leg: 'bike' | 'run'
  profile: CourseProfile
  series: Array<[number, number]>
  totalM: number
}>()

const W = 720
const H = 230
const PAD = { l: 44, r: 44, t: 12, b: 24 }
const iw = W - PAD.l - PAD.r
const ih = H - PAD.t - PAD.b

const hover = ref<number | null>(null)

const geo = computed(() => {
  const total = props.totalM || props.profile.distanceM || 1
  const scale = props.profile.distanceM > 0 ? total / props.profile.distanceM : 1
  const pts = props.profile.points.map(([d, e]) => [d * scale, e] as [number, number])
  const eles = pts.map((p) => p[1])
  let lo = Math.min(...eles)
  let hi = Math.max(...eles)
  if (hi - lo < 20) {
    const mid = (hi + lo) / 2
    lo = mid - 10
    hi = mid + 10
  }
  const x = (d: number) => PAD.l + (d / total) * iw
  const yE = (e: number) => PAD.t + ih - ((e - lo) / (hi - lo)) * ih * 0.85
  const area =
    pts.length > 1
      ? `M${x(pts[0]![0])},${PAD.t + ih} ` +
        pts.map(([d, e]) => `L${x(d).toFixed(1)},${yE(e).toFixed(1)}`).join(' ') +
        ` L${x(pts[pts.length - 1]![0])},${PAD.t + ih} Z`
      : ''
  const tv = props.series.map((s) => s[1]).filter((v) => v > 0)
  const tLo = tv.length ? Math.min(...tv) : 0
  const tHi = tv.length ? Math.max(...tv) : 1
  const span = Math.max(1e-6, tHi - tLo)
  const pad = span * 0.15
  // Power: higher = up. Pace: faster (smaller) = up.
  const yT = (v: number) => {
    const f = (v - (tLo - pad)) / (span + 2 * pad)
    return PAD.t + ih - (props.leg === 'bike' ? f : 1 - f) * ih
  }
  const line = props.series
    .map(([d, v], i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)},${yT(v).toFixed(1)}`)
    .join(' ')
  const kmStep = total > 100_000 ? 20 : total > 30_000 ? 10 : total > 12_000 ? 5 : 2
  const ticks: number[] = []
  for (let k = 0; k * 1000 <= total; k += kmStep) ticks.push(k)
  return { x, yE, yT, area, line, ticks, lo, hi, tLo, tHi, pad, total }
})

function onMove(e: MouseEvent) {
  const el = e.currentTarget as SVGElement
  const r = el.getBoundingClientRect()
  const px = ((e.clientX - r.left) / r.width) * W
  const d = ((px - PAD.l) / iw) * geo.value.total
  let best = 0
  let bd = Infinity
  props.series.forEach(([m], i) => {
    const dd = Math.abs(m - d)
    if (dd < bd) {
      bd = dd
      best = i
    }
  })
  hover.value = best
}

const label = (v: number) => (props.leg === 'bike' ? `${Math.round(v)} W` : `${fmtPace(v)}/km`)
const color = computed(() => (props.leg === 'bike' ? 'var(--sport-bike)' : 'var(--sport-run)'))
const hv = computed(() => (hover.value !== null ? props.series[hover.value] : null))
</script>

<template>
  <div>
    <svg
      :viewBox="`0 0 ${W} ${H}`"
      class="w-full h-auto cursor-crosshair"
      role="img"
      :aria-label="`${leg} pacing chart: elevation with target ${leg === 'bike' ? 'power' : 'pace'}`"
      @mousemove="onMove"
      @mouseleave="hover = null"
    >
      <line :x1="PAD.l" :x2="W - PAD.r" :y1="PAD.t + ih" :y2="PAD.t + ih" stroke="var(--line)" />
      <path v-if="geo.area" :d="geo.area" fill="var(--ink)" opacity="0.1" />
      <path :d="geo.line" fill="none" :stroke="color" stroke-width="2" stroke-linejoin="round" />
      <g v-for="k in geo.ticks" :key="k">
        <text :x="geo.x(k * 1000)" :y="H - 6" text-anchor="middle" font-size="10" fill="var(--mute)" font-family="var(--font-mono, monospace)">
          {{ k }}
        </text>
      </g>
      <text :x="PAD.l - 6" :y="PAD.t + 10" text-anchor="end" font-size="10" fill="var(--mute)" font-family="var(--font-mono, monospace)">
        {{ Math.round(geo.hi) }}m
      </text>
      <text :x="PAD.l - 6" :y="PAD.t + ih" text-anchor="end" font-size="10" fill="var(--mute)" font-family="var(--font-mono, monospace)">
        {{ Math.round(geo.lo) }}m
      </text>
      <text :x="W - PAD.r + 6" :y="geo.yT(leg === 'bike' ? geo.tHi : geo.tLo) + 3" font-size="10" :fill="color" font-family="var(--font-mono, monospace)">
        {{ label(leg === 'bike' ? geo.tHi : geo.tLo) }}
      </text>
      <text :x="W - PAD.r + 6" :y="geo.yT(leg === 'bike' ? geo.tLo : geo.tHi) + 3" font-size="10" :fill="color" font-family="var(--font-mono, monospace)">
        {{ label(leg === 'bike' ? geo.tLo : geo.tHi) }}
      </text>
      <g v-if="hv">
        <line :x1="geo.x(hv[0])" :x2="geo.x(hv[0])" :y1="PAD.t" :y2="PAD.t + ih" stroke="var(--mute)" stroke-dasharray="3 3" />
        <circle :cx="geo.x(hv[0])" :cy="geo.yT(hv[1])" r="4" :fill="color" />
      </g>
    </svg>
    <div class="flex items-center justify-between text-[11px] font-mono text-mute mt-1 min-h-[16px]">
      <span class="flex items-center gap-2">
        <span class="inline-block w-3 h-[2px] rounded" :style="{ background: color }" />
        {{ leg === 'bike' ? 'Target power' : 'Target pace' }}
        <span class="inline-block w-3 h-2 rounded-sm bg-ink opacity-10" />
        Elevation
      </span>
      <span v-if="hv" class="text-ink">{{ (hv[0] / 1000).toFixed(1) }} km · {{ label(hv[1]) }}</span>
    </div>
  </div>
</template>
