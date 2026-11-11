<script setup lang="ts">
/**
 * History of "this week vs your usual week" (ATL ÷ CTL, shared/loadRatio.ts):
 * one daily line over the selected range, on the zone bands the dial uses,
 * with a reference line at 1.0 and the owner-only race/test/illness markers.
 * Built from the same daily CTL/ATL as the Fitness vs fatigue chart, so a day
 * here is exactly that chart's ATL ÷ CTL. The tooltip is HTML above the SVG
 * (z-30) and lists the day's markers, so nothing sits on top of it.
 */
import type { Annotation, AnnotationsResponse } from '~~/shared/progress'
import { loadRatio, ratioZone, RATIO_BIG_JUMP, RATIO_JUMP, RATIO_LIGHTER, RATIO_ZONE_LABEL, weeklyLoads } from '~~/shared/loadRatio'
import { fmtDay, markersOn, markerText, TIP_CLASS, tipStyle } from '~/components/progress/format'

type FormPoint = { date: string; atl: number | null; ctl: number | null }
const props = defineProps<{ form: FormPoint[]; annotations?: AnnotationsResponse | null }>()

const root = ref<HTMLElement | null>(null)
const W = useChartWidth(root, 320, 240)
const PAD_L = 26
const PAD_R = 8
const hasNotes = computed(() => !!props.annotations && props.annotations.markers.length > 0)
const TOP = computed(() => (hasNotes.value ? 20 : 6))
const PLOT_H = 96
const bottom = computed(() => TOP.value + PLOT_H)
const H = computed(() => bottom.value + 18)

const chart = computed(() => {
  const pts = props.form
    .map((p) => ({ date: p.date, atl: p.atl, ctl: p.ctl, r: loadRatio(p.atl, p.ctl) }))
    .filter((p): p is typeof p & { r: number; atl: number; ctl: number } => p.r !== null)
  if (pts.length < 2) return null
  const rs = pts.map((p) => p.r)
  const lo = Math.min(0.6, Math.min(...rs) - 0.05)
  const hi = Math.max(1.6, Math.max(...rs) + 0.05)
  const y = (v: number) => bottom.value - ((v - lo) / (hi - lo)) * PLOT_H
  const innerW = W.value - PAD_L - PAD_R
  const xStep = innerW / (pts.length - 1)
  const P = pts.map((p, i) => ({ ...p, x: PAD_L + xStep * i, y: y(p.r) }))
  const line = P.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const bands = [
    { key: 'lighter', y0: y(lo), y1: y(RATIO_LIGHTER), fill: 'var(--mute-2)', op: 0.14 },
    { key: 'usual', y0: y(RATIO_LIGHTER), y1: y(RATIO_JUMP), fill: 'var(--positive)', op: 0.12 },
    { key: 'jump', y0: y(RATIO_JUMP), y1: y(RATIO_BIG_JUMP), fill: 'var(--warn)', op: 0.16 },
    { key: 'big_jump', y0: y(RATIO_BIG_JUMP), y1: y(hi), fill: 'var(--danger)', op: 0.14 },
  ]
  const ticks = [RATIO_LIGHTER, 1, RATIO_JUMP, RATIO_BIG_JUMP].filter((v) => v >= lo && v <= hi).map((v) => ({ v, y: y(v) }))
  const first = P[0]!.date
  const dayMs = 86_400_000
  const xOf = (iso: string) => PAD_L + ((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / dayMs) * xStep
  const labelEvery = Math.max(1, Math.ceil(P.length / (W.value < 340 ? 3 : 5)))
  const xLabels = P.filter((_, i) => i % labelEvery === 0).filter((p, i, arr) => i === 0 || p.x - arr[i - 1]!.x > 36)
  const peak = P.reduce((a, b) => (b.r > a.r ? b : a))
  return { P, line, bands, ticks, xOf, from: first, to: P[P.length - 1]!.date, xLabels, last: P[P.length - 1]!, peak, rightX: W.value - PAD_R }
})

const hoverIdx = ref<number | null>(null)
const pinned = ref<Annotation | null>(null)
const pinnedX = ref(0)
function onMove(evt: PointerEvent) {
  const c = chart.value
  if (!c) return
  const r = (evt.currentTarget as SVGElement).getBoundingClientRect()
  const x = ((evt.clientX - r.left) / r.width) * W.value
  let best = 0
  let min = Infinity
  for (let i = 0; i < c.P.length; i++) {
    const d = Math.abs(c.P[i]!.x - x)
    if (d < min) {
      min = d
      best = i
    }
  }
  hoverIdx.value = best
}
function onLeave(evt: PointerEvent) {
  if (evt.pointerType === 'mouse') {
    hoverIdx.value = null
    pinned.value = null
  }
}
function onMarker(v: { marker: Annotation; x: number } | null) {
  pinned.value = v?.marker ?? null
  if (v) pinnedX.value = v.x
}
const hover = computed(() => (hoverIdx.value !== null && chart.value ? chart.value.P[hoverIdx.value] ?? null : null))
const notes = computed(() => {
  const list = hover.value && props.annotations ? markersOn(props.annotations.markers, hover.value.date) : []
  const p = pinned.value
  if (p && !list.some((m) => m.date === p.date && m.label === p.label)) list.unshift(p)
  return list
})
const tipX = computed(() => (hover.value ? hover.value.x : pinnedX.value))
const loads = computed(() => (hover.value ? weeklyLoads(hover.value.atl, hover.value.ctl) : null))
const zoneName = (r: number) => {
  const z = ratioZone(r)
  return z === 'unknown' ? '' : RATIO_ZONE_LABEL[z]
}
</script>

<template>
  <div v-if="chart" ref="root" class="relative">
    <div class="flex items-baseline justify-between gap-2 mb-1.5">
      <div class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Week vs usual · history</div>
      <div class="text-[10.5px] font-mono text-mute-2 tnum">peak {{ chart.peak.r.toFixed(2) }} · {{ fmtDay(chart.peak.date, false) }}</div>
    </div>
    <svg
      :viewBox="`0 0 ${W} ${H}`"
      :width="W"
      :height="H"
      class="block w-full h-auto cursor-crosshair select-none"
      style="touch-action: pan-y"
      role="img"
      :aria-label="`Week versus usual week, daily ratio. Latest ${chart.last.r.toFixed(2)}, ${zoneName(chart.last.r)}; peak ${chart.peak.r.toFixed(2)} on ${chart.peak.date}`"
      @pointermove="onMove"
      @pointerdown="onMove"
      @pointerleave="onLeave"
    >
      <rect v-for="b in chart.bands" :key="b.key" :x="PAD_L" :y="b.y1" :width="W - PAD_L - PAD_R" :height="Math.max(0, b.y0 - b.y1)" :fill="b.fill" :fill-opacity="b.op" />
      <line v-for="t in chart.ticks" :key="`g${t.v}`" :x1="PAD_L" :x2="W - PAD_R" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" :stroke-dasharray="t.v === 1 ? '3 3' : undefined" :opacity="t.v === 1 ? 1 : 0.7" />
      <text v-for="t in chart.ticks" :key="`l${t.v}`" :x="PAD_L - 5" :y="t.y + 3" text-anchor="end" fill="var(--mute-2)" class="lr-tick">{{ t.v.toFixed(t.v === 1 ? 1 : 1) }}</text>
      <path :d="chart.line" fill="none" stroke="var(--ink)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
      <circle :cx="chart.last.x" :cy="chart.last.y" r="4" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" />
      <text v-for="(l, i) in chart.xLabels" :key="`x${i}`" :x="l.x" :y="H - 4" :text-anchor="i === 0 ? 'start' : 'middle'" fill="var(--mute-2)" class="lr-tick">{{ fmtDay(l.date, false) }}</text>

      <template v-if="hover">
        <line :x1="hover.x" :x2="hover.x" :y1="TOP" :y2="bottom" stroke="var(--ink)" stroke-width="1" opacity="0.25" pointer-events="none" />
        <circle :cx="hover.x" :cy="hover.y" r="3.5" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" pointer-events="none" />
      </template>

      <ProgressTimelineMarkers
        v-if="annotations && hasNotes"
        :markers="annotations.markers"
        :x-of="chart.xOf"
        :from="chart.from"
        :to="chart.to"
        :top="2"
        :bottom="bottom"
        :left="PAD_L"
        :right="chart.rightX"
        :show-phases="false"
        @hover="onMarker"
      />
    </svg>
    <div class="flex flex-wrap gap-x-3 gap-y-0.5 mt-1.5 text-[10.5px] font-mono text-mute">
      <span class="flex items-center gap-1"><span class="w-2.5 h-2 rounded-sm bg-mute-2/40" />Lighter</span>
      <span class="flex items-center gap-1"><span class="w-2.5 h-2 rounded-sm bg-positive/35" />Usual</span>
      <span class="flex items-center gap-1"><span class="w-2.5 h-2 rounded-sm bg-warn/40" />Big jump</span>
      <span class="flex items-center gap-1"><span class="w-2.5 h-2 rounded-sm bg-danger/35" />Very big jump</span>
    </div>
    <div v-if="annotations && hasNotes" class="mt-1.5">
      <ProgressMarkersLegend :markers="annotations.markers" :from="chart.from" :to="chart.to" :phases="false" />
    </div>

    <div v-if="hover || pinned" :class="TIP_CLASS" :style="tipStyle((tipX / W) * 100, `${TOP + 6}px`)" role="status">
      <div v-for="(m, i) in notes" :key="`${m.date}-${i}`" class="mb-1 pb-1 border-b border-line/70 text-ink break-words line-clamp-3">
        <span class="text-accent mr-1">●</span>{{ markerText(m) }}
      </div>
      <template v-if="hover">
        <div class="text-mute uppercase tracking-mono mb-1">{{ fmtDay(hover.date) }}</div>
        <div class="flex justify-between gap-3"><span class="text-mute">Ratio</span><span class="text-ink font-bold tnum">{{ hover.r.toFixed(2) }}</span></div>
        <div class="text-ink-2">{{ zoneName(hover.r) }}</div>
        <div v-if="loads" class="text-mute-2 mt-0.5 tnum">week pace {{ loads.weekPace }} vs usual {{ loads.usualWeek }}</div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.lr-tick {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
</style>
