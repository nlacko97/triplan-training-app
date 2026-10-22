<script setup lang="ts">
/**
 * The analysis canvas' chart: every metric stacked in its own lane on ONE
 * shared x-axis (time or distance), with lap/interval shading, a single
 * playhead, an optional ghost trace per lane and drag-to-zoom.
 *
 * Indexing: the playhead model speaks in sample FRACTIONS (i / (n-1)) so it is
 * independent of the x mode. `x` maps each sample to its axis value (seconds
 * or metres, non-decreasing); `domain` is the visible window as fractions.
 *
 * Interaction
 *   mouse  move = preview cursor · click = seek · drag = zoom to range
 *   touch  drag = scrub (page still scrolls vertically) · lift = seek
 * Each lane prints its value under the cursor next to its label, so there is
 * no floating tooltip to chase.
 */
import { fractionalIndexOf, valueAtIndex } from '~~/server/services/replay/align'

export type TelemetryLane = {
  key: string
  label: string
  unit: string
  color: string
  values: (number | null)[]
  ghost?: (number | null)[] | null
  /** Faster-is-up pace lanes. */
  invert?: boolean
  area?: boolean
  /** Lane height in px. */
  height: number
  format: (v: number) => string
  /** Rolling-mean window in samples (display only). */
  smooth?: number
}

export type TelemetryBand = { f0: number; f1: number; kind: 'work' | 'rest' | 'split'; active: boolean; selected: boolean }

const props = defineProps<{
  lanes: TelemetryLane[]
  /** Axis value per sample (seconds or metres). */
  x: number[]
  xMode: 'time' | 'distance'
  /** Visible window, sample fractions. */
  domain: [number, number]
  bands: TelemetryBand[]
  /** Cursor (hover or playhead), sample fraction. */
  cursor: number | null
  /** Playhead (committed), sample fraction — drawn even while hovering elsewhere. */
  playhead: number | null
  label: string
}>()

const emit = defineEmits<{
  hover: [frac: number | null]
  seek: [frac: number]
  zoom: [range: [number, number]]
}>()

const root = ref<HTMLElement | null>(null)
const width = ref(800)
let ro: ResizeObserver | null = null
onMounted(() => {
  if (!root.value) return
  width.value = root.value.clientWidth || 800
  ro = new ResizeObserver((entries) => {
    const w = entries[0]?.contentRect.width
    if (w && Math.abs(w - width.value) > 0.5) width.value = w
  })
  ro.observe(root.value)
})
onBeforeUnmount(() => ro?.disconnect())

const PAD_L = 0
const PAD_R = 0
const LABEL_H = 18
const LANE_GAP = 10
const AXIS_H = 22

const n = computed(() => props.x.length)
const plotW = computed(() => Math.max(10, width.value - PAD_L - PAD_R))

const lo = computed(() => Math.max(0, Math.floor(props.domain[0] * (n.value - 1))))
const hi = computed(() => Math.min(n.value - 1, Math.ceil(props.domain[1] * (n.value - 1))))
const x0 = computed(() => valueAtIndex(props.x, props.domain[0] * (n.value - 1)) ?? 0)
const x1 = computed(() => {
  const v = valueAtIndex(props.x, props.domain[1] * (n.value - 1)) ?? 1
  return v > x0.value ? v : x0.value + 1
})

function px(xv: number): number {
  return PAD_L + ((xv - x0.value) / (x1.value - x0.value)) * plotW.value
}
function fracToPx(f: number): number {
  return px(valueAtIndex(props.x, f * (n.value - 1)) ?? 0)
}
function pxToFrac(p: number): number {
  const xv = x0.value + ((p - PAD_L) / plotW.value) * (x1.value - x0.value)
  return n.value > 1 ? fractionalIndexOf(props.x, xv) / (n.value - 1) : 0
}

// ── lane geometry ───────────────────────────────────────────────────────
function smoothSeries(v: (number | null)[], k: number): (number | null)[] {
  if (!k || k <= 1) return v
  const half = Math.floor(k / 2)
  const out: (number | null)[] = new Array(v.length).fill(null)
  for (let i = 0; i < v.length; i++) {
    if (v[i] == null) continue
    let s = 0
    let c = 0
    for (let j = Math.max(0, i - half); j <= Math.min(v.length - 1, i + half); j++) {
      const y = v[j]
      if (y != null) {
        s += y
        c++
      }
    }
    out[i] = c ? s / c : null
  }
  return out
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))
  return sorted[i]!
}

type LaneGeo = {
  lane: TelemetryLane
  top: number
  h: number
  path: string
  areaPath: string | null
  ghostPath: string | null
  min: number
  max: number
  series: (number | null)[]
  ticks: { y: number; label: string }[]
}

function niceStep(span: number, target: number): number {
  const raw = span / Math.max(1, target)
  const mag = 10 ** Math.floor(Math.log10(raw))
  const f = raw / mag
  const step = f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10
  return step * mag
}

const geo = computed<LaneGeo[]>(() => {
  const out: LaneGeo[] = []
  let top = 0
  for (const lane of props.lanes) {
    // Never draw more than ~1 point per 2.5 px: smooth harder when zoomed out.
    const k = lane.area ? 0 : Math.max(lane.smooth ?? 0, Math.round((2.5 * (hi.value - lo.value)) / plotW.value))
    const series = smoothSeries(lane.values, k)
    const ghost = lane.ghost ? smoothSeries(lane.ghost, k) : null
    const vis: number[] = []
    for (let i = lo.value; i <= hi.value; i++) {
      const v = series[i]
      if (v != null && Number.isFinite(v)) vis.push(v)
      const g = ghost?.[i]
      if (g != null && Number.isFinite(g)) vis.push(g)
    }
    vis.sort((a, b) => a - b)
    // Robust scale: trim spikes so one sprint doesn't flatten the lane.
    let min = quantile(vis, lane.area ? 0 : 0.01)
    let max = quantile(vis, lane.area ? 1 : 0.995)
    if (lane.key === 'power' || lane.key === 'cadence') min = 0
    if (max - min < 1e-6) max = min + 1
    const padV = (max - min) * 0.08
    if (!lane.area && min !== 0) min -= padV
    max += padV
    const plotTop = top + LABEL_H
    const h = lane.height
    const yOf = (v: number) => {
      const t = (v - min) / (max - min)
      const tt = lane.invert ? t : 1 - t
      return plotTop + Math.max(0, Math.min(1, tt)) * h
    }
    const build = (s: (number | null)[]) => {
      let d = ''
      let pen = false
      for (let i = lo.value; i <= hi.value; i++) {
        const v = s[i]
        if (v == null || !Number.isFinite(v)) {
          pen = false
          continue
        }
        const X = px(props.x[i]!).toFixed(1)
        const Y = yOf(v).toFixed(1)
        d += pen ? `L${X} ${Y}` : `M${X} ${Y}`
        pen = true
      }
      return d
    }
    const path = build(series)
    let areaPath: string | null = null
    if (lane.area && path) {
      const base = (plotTop + h).toFixed(1)
      areaPath = path
        .split('M')
        .filter(Boolean)
        .map((seg) => {
          const pts = seg.split('L')
          const first = pts[0]!.split(' ')[0]
          const last = pts[pts.length - 1]!.split(' ')[0]
          return `M${first} ${base}L${seg}L${last} ${base}Z`
        })
        .join('')
    }
    const step = niceStep(max - min, h > 80 ? 3 : 2)
    const ticks: { y: number; label: string }[] = []
    for (let v = Math.ceil(min / step) * step; v <= max; v += step) {
      const y = yOf(v)
      if (y > plotTop + 6 && y < plotTop + h - 2) ticks.push({ y, label: lane.format(v) })
    }
    out.push({ lane, top, h, path, areaPath, ghostPath: ghost ? build(ghost) : null, min, max, series, ticks })
    top += LABEL_H + h + LANE_GAP
  }
  return out
})

const lanesH = computed(() => geo.value.reduce((s, g) => s + LABEL_H + g.h + LANE_GAP, 0))
const totalH = computed(() => lanesH.value + AXIS_H)

// ── x axis ─────────────────────────────────────────────────────────────
function fmtAxis(v: number): string {
  if (props.xMode === 'distance') {
    const km = v / 1000
    return x1.value - x0.value < 3000 ? `${km.toFixed(1)}` : `${Math.round(km)}`
  }
  const s = Math.round(v)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  if (x1.value - x0.value < 600) return `${h ? `${h}:` : ''}${h ? String(m).padStart(2, '0') : m}:${String(r).padStart(2, '0')}`
  return h ? `${h}:${String(m).padStart(2, '0')}` : `${m}′`
}
const xTicks = computed(() => {
  const span = x1.value - x0.value
  const target = Math.max(2, Math.floor(plotW.value / 90))
  let step: number
  if (props.xMode === 'distance') step = niceStep(span, target)
  else {
    const cands = [15, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200]
    step = cands.find((c) => span / c <= target) ?? 7200
  }
  const out: { x: number; label: string }[] = []
  for (let v = Math.ceil(x0.value / step) * step; v <= x1.value + 1e-6; v += step) {
    const X = px(v)
    // Keep clear of the unit label at the right edge.
    if (X < PAD_L + plotW.value - 44) out.push({ x: X, label: fmtAxis(v) })
  }
  return out
})
const xUnit = computed(() => (props.xMode === 'distance' ? 'km' : x1.value - x0.value < 600 ? 'm:ss' : 'time'))

// ── bands / cursor ─────────────────────────────────────────────────────
const bandRects = computed(() =>
  props.bands
    .filter((b) => b.f1 >= props.domain[0] && b.f0 <= props.domain[1])
    .map((b) => {
      const a = Math.max(PAD_L, fracToPx(b.f0))
      const z = Math.min(PAD_L + plotW.value, fracToPx(b.f1))
      return { ...b, x: a, w: Math.max(1, z - a) }
    }),
)

const cursorPx = computed(() => {
  const c = props.cursor
  if (c == null || c < props.domain[0] || c > props.domain[1]) return null
  return fracToPx(c)
})
const playheadPx = computed(() => {
  const c = props.playhead
  if (c == null || c < props.domain[0] || c > props.domain[1]) return null
  return fracToPx(c)
})

function laneValueAt(g: LaneGeo, frac: number | null): string {
  if (frac == null) return ''
  const v = valueAtIndex(g.lane.values, frac * (n.value - 1))
  return v == null || !Number.isFinite(v) ? '—' : g.lane.format(v)
}
function ghostValueAt(g: LaneGeo, frac: number | null): string | null {
  if (frac == null || !g.lane.ghost) return null
  const v = valueAtIndex(g.lane.ghost, frac * (n.value - 1))
  return v == null || !Number.isFinite(v) ? null : g.lane.format(v)
}
function dotY(g: LaneGeo, frac: number | null): number | null {
  if (frac == null) return null
  const v = valueAtIndex(g.series, frac * (n.value - 1))
  if (v == null) return null
  const t = (v - g.min) / (g.max - g.min)
  const tt = g.lane.invert ? t : 1 - t
  return g.top + LABEL_H + Math.max(0, Math.min(1, tt)) * g.h
}

const cursorLabel = computed(() => {
  const c = props.cursor
  if (c == null) return null
  const xv = valueAtIndex(props.x, c * (n.value - 1))
  if (xv == null) return null
  if (props.xMode === 'distance') return `${(xv / 1000).toFixed(2)} km`
  const s = Math.round(xv)
  const h = Math.floor(s / 3600)
  return h ? `${h}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})

// ── pointer ────────────────────────────────────────────────────────────
const svgEl = ref<SVGSVGElement | null>(null)
const drag = ref<{ start: number; cur: number; id: number } | null>(null)
let touchScrub = false

function localX(e: PointerEvent): number {
  const r = svgEl.value!.getBoundingClientRect()
  return Math.max(PAD_L, Math.min(PAD_L + plotW.value, e.clientX - r.left))
}
function onDown(e: PointerEvent) {
  if (!svgEl.value || e.button > 0) return
  const p = localX(e)
  if (e.pointerType === 'touch') {
    touchScrub = true
    emit('hover', pxToFrac(p))
    return
  }
  drag.value = { start: p, cur: p, id: e.pointerId }
  svgEl.value.setPointerCapture(e.pointerId)
}
function onMove(e: PointerEvent) {
  if (!svgEl.value) return
  const p = localX(e)
  if (drag.value) drag.value.cur = p
  emit('hover', pxToFrac(p))
}
function onUp(e: PointerEvent) {
  if (!svgEl.value) return
  const p = localX(e)
  if (touchScrub) {
    touchScrub = false
    emit('seek', pxToFrac(p))
    return
  }
  const d = drag.value
  drag.value = null
  if (d) svgEl.value.releasePointerCapture?.(d.id)
  if (d && Math.abs(d.cur - d.start) > 8) {
    const a = pxToFrac(Math.min(d.start, d.cur))
    const b = pxToFrac(Math.max(d.start, d.cur))
    if (b - a > 0.002) emit('zoom', [a, b])
  } else {
    emit('seek', pxToFrac(p))
  }
}
function onLeave() {
  if (!drag.value) emit('hover', null)
}
function onCancel() {
  drag.value = null
  touchScrub = false
  emit('hover', null)
}
const brush = computed(() => {
  const d = drag.value
  if (!d || Math.abs(d.cur - d.start) < 4) return null
  return { x: Math.min(d.start, d.cur), w: Math.abs(d.cur - d.start) }
})
</script>

<template>
  <div ref="root" class="relative select-none">
    <svg
      ref="svgEl"
      :width="width"
      :height="totalH"
      :viewBox="`0 0 ${width} ${totalH}`"
      class="block overflow-visible touch-pan-y cursor-crosshair"
      role="img"
      :aria-label="label"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onCancel"
      @pointerleave="onLeave"
    >
      <!-- lap / interval shading spans every lane -->
      <g>
        <template v-for="(b, i) in bandRects" :key="i">
          <rect
            v-if="b.kind === 'work' || b.selected || b.active"
            :x="b.x"
            :y="0"
            :width="b.w"
            :height="lanesH - LANE_GAP"
            :style="{
              fill: 'var(--tl-band)',
              opacity: b.selected ? 0.17 : b.active ? 0.13 : 0.09,
            }"
          />
          <line
            v-if="b.kind !== 'work' && b.x > PAD_L + 1"
            :x1="b.x" :x2="b.x" :y1="0" :y2="lanesH - LANE_GAP"
            class="stroke-line" stroke-width="1" stroke-dasharray="2 3"
          />
        </template>
      </g>

      <g v-for="g in geo" :key="g.lane.key">
        <!-- lane label + value under cursor -->
        <text :x="PAD_L" :y="g.top + 11" class="tl-label">{{ g.lane.label }}</text>
        <text :x="PAD_L + plotW" :y="g.top + 11" text-anchor="end" class="tl-value">
          <tspan v-if="cursor !== null" class="tl-strong">{{ laneValueAt(g, cursor) }}</tspan>
          <tspan v-if="cursor !== null" dx="3">{{ g.lane.unit }}</tspan>
          <tspan v-if="ghostValueAt(g, cursor)" dx="8" class="tl-ghost">ghost {{ ghostValueAt(g, cursor) }}</tspan>
        </text>
        <!-- baseline + gridlines -->
        <line :x1="PAD_L" :x2="PAD_L + plotW" :y1="g.top + LABEL_H + g.h" :y2="g.top + LABEL_H + g.h" class="stroke-line" stroke-width="1" />
        <g v-for="(t, k) in g.ticks" :key="k">
          <line :x1="PAD_L" :x2="PAD_L + plotW" :y1="t.y" :y2="t.y" class="stroke-line" stroke-width="1" stroke-dasharray="1 4" />
          <text :x="PAD_L + 2" :y="t.y - 3" class="tl-tick">{{ t.label }}</text>
        </g>
        <path v-if="g.areaPath" :d="g.areaPath" :style="{ fill: g.lane.color, opacity: 0.16 }" />
        <path v-if="g.ghostPath" :d="g.ghostPath" fill="none" class="stroke-mute" stroke-width="1.5" stroke-dasharray="3 3" stroke-linejoin="round" />
        <path :d="g.path" fill="none" :style="{ stroke: g.lane.color }" :stroke-width="g.lane.area ? 1.5 : 1.75" stroke-linejoin="round" stroke-linecap="round" />
        <circle
          v-if="cursorPx !== null && dotY(g, cursor) !== null"
          :cx="cursorPx" :cy="dotY(g, cursor)!" r="4"
          :style="{ fill: g.lane.color }" class="stroke-card" stroke-width="2"
        />
      </g>

      <!-- playhead (committed) and cursor -->
      <line v-if="playheadPx !== null && playheadPx !== cursorPx" :x1="playheadPx" :x2="playheadPx" :y1="0" :y2="lanesH - LANE_GAP" class="stroke-mute-2" stroke-width="1" />
      <line v-if="cursorPx !== null" :x1="cursorPx" :x2="cursorPx" :y1="0" :y2="lanesH - LANE_GAP" class="stroke-ink" stroke-width="1" />

      <!-- brush -->
      <rect v-if="brush" :x="brush.x" y="0" :width="brush.w" :height="lanesH - LANE_GAP" class="fill-ink" opacity="0.08" />
      <rect v-if="brush" :x="brush.x" y="0" :width="brush.w" :height="lanesH - LANE_GAP" fill="none" class="stroke-ink" stroke-width="1" stroke-dasharray="3 2" />

      <!-- x axis -->
      <g :transform="`translate(0 ${lanesH - LANE_GAP + 4})`">
        <text v-for="(t, i) in xTicks" :key="i" :x="t.x" y="12" :text-anchor="t.x < 14 ? 'start' : 'middle'" class="tl-tick">{{ t.label }}</text>
        <text :x="PAD_L + plotW" y="12" text-anchor="end" class="tl-tick tl-unit">{{ xUnit }}</text>
        <g v-if="cursorPx !== null && cursorLabel">
          <rect :x="cursorPx - 30" y="0" width="60" height="16" rx="8" class="fill-ink" />
          <text :x="cursorPx" y="11.5" text-anchor="middle" class="tl-cursor">{{ cursorLabel }}</text>
        </g>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.tl-label {
  font: 600 9.5px/1 'JetBrains Mono', ui-monospace, monospace;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  fill: var(--mute);
}
.tl-value {
  font: 500 10.5px/1 'JetBrains Mono', ui-monospace, monospace;
  fill: var(--mute);
}
.tl-strong {
  font-weight: 700;
  font-size: 12px;
  fill: var(--ink);
}
.tl-ghost {
  fill: var(--mute-2);
}
.tl-tick {
  font: 400 9px/1 'JetBrains Mono', ui-monospace, monospace;
  fill: var(--mute);
  paint-order: stroke;
  stroke: var(--surface);
  stroke-width: 3px;
  stroke-linejoin: round;
  font-variant-numeric: tabular-nums;
}
.tl-unit {
  text-transform: uppercase;
  letter-spacing: 0.1em;
}
.tl-cursor {
  font: 600 9.5px/1 'JetBrains Mono', ui-monospace, monospace;
  fill: var(--bg);
  font-variant-numeric: tabular-nums;
}
.stroke-line { stroke: var(--line); }
.stroke-mute { stroke: var(--mute); }
.stroke-mute-2 { stroke: var(--mute-2); }
.stroke-ink { stroke: var(--ink); }
.stroke-card { stroke: var(--surface); }
.fill-ink { fill: var(--ink); }
</style>
