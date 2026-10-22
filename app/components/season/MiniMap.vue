<script setup lang="ts">
/**
 * Mini-map under the river: the whole season as weekly load bars + a CTL
 * line, with a draggable brush showing the visible window. Drag the brush to
 * pan, drag its edges to resize (zoom), click elsewhere to jump there.
 */
import type { SeasonResponse } from '~~/server/services/season/types'
import { clampView, dayIndex, type SeasonView } from './scale'

const props = defineProps<{
  data: SeasonResponse
  view: SeasonView
  width: number
  gutterLeft: number
  gutterRight: number
}>()
const emit = defineEmits<{ 'update:view': [SeasonView] }>()

const H = 44
const total = computed(() => props.data.days.length)
const plotW = computed(() => Math.max(60, props.width - props.gutterLeft - props.gutterRight))
const pxPerDay = computed(() => plotW.value / Math.max(1, total.value))
const xOfIdx = (i: number) => props.gutterLeft + i * pxPerDay.value

const bars = computed(() => {
  const weeks = props.data.weeks
  const max = Math.max(1, ...weeks.map((w) => Math.max(w.load, w.plannedLoad)))
  return weeks.map((w) => {
    const i = dayIndex(w.weekStart, props.data.start)
    const lo = Math.max(0, i)
    const hi = Math.min(total.value, i + 7)
    const x = xOfIdx(lo)
    const bw = Math.max(1, (hi - lo) * pxPerDay.value - 0.8)
    const h = (Math.max(w.load, 0) / max) * (H - 6)
    const ph = (Math.max(w.plannedLoad, 0) / max) * (H - 6)
    return { key: w.weekStart, x, bw, h, ph, projected: w.projected }
  })
})

const ctlPath = computed(() => {
  const days = props.data.days
  const vals = days.map((d) => d.ctl).filter((v): v is number => v !== null)
  if (!vals.length) return { done: '', proj: '' }
  const max = Math.max(1, ...vals)
  const pt = (d: (typeof days)[number], i: number) =>
    `${xOfIdx(i + 0.5).toFixed(1)},${(H - 3 - ((d.ctl as number) / max) * (H - 8)).toFixed(1)}`
  let done = ''
  let proj = ''
  days.forEach((d, i) => {
    if (d.ctl === null) return
    if (d.projected) {
      if (!proj && i > 0 && days[i - 1]!.ctl !== null) proj = `M${pt(days[i - 1]!, i - 1)}`
      proj += `${proj ? 'L' : 'M'}${pt(d, i)}`
    } else done += `${done ? 'L' : 'M'}${pt(d, i)}`
  })
  return { done, proj }
})

const todayX = computed(() => xOfIdx(dayIndex(props.data.today, props.data.start) + 0.5))
const brush = computed(() => ({
  x: xOfIdx(props.view.start),
  w: Math.max(6, props.view.span * pxPerDay.value),
}))

/* ───────────── interaction ───────────── */
const svgEl = ref<SVGSVGElement | null>(null)
type Drag = { mode: 'move' | 'left' | 'right'; startX: number; view: SeasonView }
let drag: Drag | null = null

function idxAt(clientX: number): number {
  const r = svgEl.value?.getBoundingClientRect()
  if (!r) return 0
  return (clientX - r.left - props.gutterLeft) / pxPerDay.value
}

function onDown(e: PointerEvent, mode: Drag['mode']) {
  e.stopPropagation()
  ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
  drag = { mode, startX: e.clientX, view: { ...props.view } }
}
function onMove(e: PointerEvent) {
  if (!drag) return
  const dd = (e.clientX - drag.startX) / pxPerDay.value
  const v = drag.view
  if (drag.mode === 'move') emit('update:view', clampView({ start: v.start + dd, span: v.span }, total.value))
  else if (drag.mode === 'left') {
    const start = Math.min(v.start + dd, v.start + v.span - 2.5)
    emit('update:view', clampView({ start, span: v.start + v.span - start }, total.value))
  } else emit('update:view', clampView({ start: v.start, span: v.span + dd }, total.value))
}
function onUp() {
  drag = null
}
function onTrackDown(e: PointerEvent) {
  const i = idxAt(e.clientX)
  emit('update:view', clampView({ start: i - props.view.span / 2, span: props.view.span }, total.value))
  drag = { mode: 'move', startX: e.clientX, view: { start: i - props.view.span / 2, span: props.view.span } }
  svgEl.value?.setPointerCapture?.(e.pointerId)
}
</script>

<template>
  <svg
    ref="svgEl"
    :width="width"
    :height="H"
    class="block select-none touch-none"
    role="img"
    aria-label="Season overview. Drag the highlighted window to pan the timeline."
    @pointerdown="onTrackDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
  >
    <rect :x="gutterLeft" y="0" :width="plotW" :height="H" rx="6" fill="var(--surface)" stroke="var(--line)" />
    <g>
      <template v-for="b in bars" :key="b.key">
        <rect
          v-if="b.ph > 0"
          :x="b.x"
          :y="H - 3 - b.ph"
          :width="b.bw"
          :height="b.ph"
          fill="none"
          stroke="var(--mute-2)"
          stroke-width="0.8"
          stroke-dasharray="2 2"
        />
        <rect
          v-if="b.h > 0"
          :x="b.x"
          :y="H - 3 - b.h"
          :width="b.bw"
          :height="b.h"
          fill="var(--mute)"
          :opacity="b.projected ? 0.25 : 0.55"
        />
      </template>
    </g>
    <path v-if="ctlPath.done" :d="ctlPath.done" fill="none" stroke="var(--accent)" stroke-width="1.4" />
    <path
      v-if="ctlPath.proj"
      :d="ctlPath.proj"
      fill="none"
      stroke="var(--accent)"
      stroke-width="1.4"
      stroke-dasharray="3 3"
    />
    <line :x1="todayX" :x2="todayX" y1="0" :y2="H" stroke="var(--ink)" stroke-width="1" opacity="0.5" />
    <g>
      <rect
        :x="brush.x"
        y="1"
        :width="brush.w"
        :height="H - 2"
        rx="4"
        fill="var(--accent)"
        fill-opacity="0.12"
        stroke="var(--accent)"
        stroke-width="1.5"
        class="cursor-grab"
        @pointerdown="onDown($event, 'move')"
      />
      <rect
        :x="brush.x - 4"
        y="1"
        width="8"
        :height="H - 2"
        fill="transparent"
        class="cursor-ew-resize"
        @pointerdown="onDown($event, 'left')"
      />
      <rect
        :x="brush.x + brush.w - 4"
        y="1"
        width="8"
        :height="H - 2"
        fill="transparent"
        class="cursor-ew-resize"
        @pointerdown="onDown($event, 'right')"
      />
    </g>
  </svg>
</template>
