<script setup lang="ts">
/**
 * One-series chart for the Technique page: a line over time or a scatter
 * against a numeric x (pace), with an optional fitted line. Single axis, thin
 * marks, recessive grid, text in ink tokens, hover tooltip with a nearest-point
 * crosshair. Measured client-side, so render it inside <ClientOnly>.
 */
type Pt = { x: number; y: number | null; label: string; highlight?: boolean }

const props = withDefaults(
  defineProps<{
    points: Pt[]
    mode?: 'line' | 'scatter'
    unit?: string
    dec?: number
    height?: number
    /** [x0,y0,x1,y1] straight line drawn behind the points (regression). */
    fit?: [number, number, number, number] | null
    /** Draw a zero / reference line at this y. */
    refY?: number | null
    xFormat?: (x: number) => string
    /** Flip the y axis so "lower is better" metrics rise when they improve. */
    invert?: boolean
    color?: string
    desc: string
  }>(),
  { mode: 'line', xFormat: undefined, unit: '', dec: 0, height: 150, fit: null, refY: null, invert: false, color: 'var(--accent)' },
)

const wrap = ref<HTMLElement | null>(null)
const width = ref(0)
let ro: ResizeObserver | null = null
onMounted(() => {
  if (!wrap.value) return
  width.value = wrap.value.clientWidth
  ro = new ResizeObserver(() => (width.value = wrap.value?.clientWidth ?? 0))
  ro.observe(wrap.value)
})
onBeforeUnmount(() => ro?.disconnect())

const M = { l: 38, r: 10, t: 8, b: 22 }
const valid = computed(() => props.points.filter((p): p is Pt & { y: number } => p.y !== null && Number.isFinite(p.y)))

const dom = computed(() => {
  const v = valid.value
  if (v.length === 0) return null
  let x0 = Math.min(...v.map((p) => p.x))
  let x1 = Math.max(...v.map((p) => p.x))
  let y0 = Math.min(...v.map((p) => p.y))
  let y1 = Math.max(...v.map((p) => p.y))
  if (props.fit) {
    y0 = Math.min(y0, props.fit[1], props.fit[3])
    y1 = Math.max(y1, props.fit[1], props.fit[3])
  }
  if (props.refY !== null) {
    y0 = Math.min(y0, props.refY)
    y1 = Math.max(y1, props.refY)
  }
  if (x1 === x0) x1 = x0 + 1
  const pad = (y1 - y0 || 1) * 0.12
  return { x0, x1, y0: y0 - pad, y1: y1 + pad }
})

const iw = computed(() => Math.max(10, width.value - M.l - M.r))
const ih = computed(() => props.height - M.t - M.b)
const sx = (x: number) => (dom.value ? M.l + ((x - dom.value.x0) / (dom.value.x1 - dom.value.x0)) * iw.value : 0)
const sy = (y: number) => {
  const d = dom.value
  if (!d) return 0
  const t = (y - d.y0) / (d.y1 - d.y0)
  return M.t + (props.invert ? t : 1 - t) * ih.value
}

const path = computed(() => {
  if (props.mode !== 'line') return ''
  let d = ''
  let pen = false
  for (const p of props.points) {
    if (p.y === null) {
      pen = false
      continue
    }
    d += `${pen ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`
    pen = true
  }
  return d
})

const yTicks = computed(() => {
  const d = dom.value
  if (!d) return []
  return [0, 0.5, 1].map((t) => d.y0 + t * (d.y1 - d.y0))
})
const xTicks = computed(() => {
  const d = dom.value
  if (!d) return []
  const n = width.value < 420 ? 3 : 5
  return Array.from({ length: n }, (_, i) => d.x0 + (i / (n - 1)) * (d.x1 - d.x0))
})
const fmtY = (v: number) => v.toFixed(props.dec)
const fmtX = (x: number) => (props.xFormat ? props.xFormat(x) : new Date(x * 86_400_000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))

const hover = ref<number | null>(null)
function onMove(e: PointerEvent) {
  const rect = (e.currentTarget as SVGElement).getBoundingClientRect()
  const px = e.clientX - rect.left
  let best = -1
  let bd = Infinity
  valid.value.forEach((p, i) => {
    const dd = Math.abs(sx(p.x) - px)
    if (dd < bd) {
      bd = dd
      best = i
    }
  })
  hover.value = best >= 0 ? best : null
}
const hp = computed(() => (hover.value === null ? null : (valid.value[hover.value] ?? null)))
</script>

<template>
  <div ref="wrap" class="relative w-full select-none" :style="{ height: `${height}px` }">
    <svg
      v-if="dom && width > 0"
      :width="width"
      :height="height"
      role="img"
      :aria-label="desc"
      class="block touch-pan-y"
      @pointermove="onMove"
      @pointerleave="hover = null"
    >
      <g>
        <line v-for="t in yTicks" :key="t" :x1="M.l" :x2="width - M.r" :y1="sy(t)" :y2="sy(t)" stroke="var(--line)" stroke-width="1" />
        <text v-for="t in yTicks" :key="`l${t}`" :x="M.l - 6" :y="sy(t) + 3.5" text-anchor="end" font-size="10" font-family="var(--font-mono, monospace)" fill="var(--mute)">{{ fmtY(t) }}</text>
        <text v-for="(t, i) in xTicks" :key="`x${t}`" :x="sx(t)" :y="height - 6" :text-anchor="i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'" font-size="10" font-family="var(--font-mono, monospace)" fill="var(--mute)">{{ fmtX(t) }}</text>
      </g>
      <line v-if="refY !== null" :x1="M.l" :x2="width - M.r" :y1="sy(refY)" :y2="sy(refY)" stroke="var(--mute)" stroke-width="1" stroke-dasharray="3 3" />
      <line v-if="fit" :x1="sx(fit[0])" :y1="sy(fit[1])" :x2="sx(fit[2])" :y2="sy(fit[3])" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="5 4" />
      <path v-if="mode === 'line'" :d="path" fill="none" :stroke="color" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      <template v-if="mode === 'line'">
        <circle v-for="(p, i) in valid" :key="i" :cx="sx(p.x)" :cy="sy(p.y)" r="3" :fill="color" stroke="var(--surface, var(--card))" stroke-width="2" />
      </template>
      <template v-else>
        <circle
          v-for="(p, i) in valid"
          :key="i"
          :cx="sx(p.x)"
          :cy="sy(p.y)"
          :r="p.highlight ? 4.5 : 3.5"
          :fill="p.highlight ? color : 'var(--mute-2, var(--mute))'"
          :fill-opacity="p.highlight ? 1 : 0.55"
          stroke="var(--surface, var(--card))"
          stroke-width="1.5"
        />
      </template>
      <g v-if="hp">
        <line :x1="sx(hp.x)" :x2="sx(hp.x)" :y1="M.t" :y2="M.t + ih" stroke="var(--ink)" stroke-opacity="0.25" />
        <circle :cx="sx(hp.x)" :cy="sy(hp.y)" r="5" fill="none" stroke="var(--ink)" stroke-width="2" />
      </g>
    </svg>
    <div
      v-if="hp && width > 0"
      class="pointer-events-none absolute z-10 rounded-md border border-line bg-card px-2 py-1 text-[11px] leading-tight shadow-sm"
      :style="{ left: `${Math.min(Math.max(sx(hp.x), 60), width - 60)}px`, top: `${Math.max(sy(hp.y) - 8, 0)}px`, transform: 'translate(-50%, -100%)' }"
    >
      <div class="font-mono tnum text-ink">{{ fmtY(hp.y) }}{{ unit ? ` ${unit}` : '' }}</div>
      <div class="font-mono text-mute-2">{{ hp.label }}</div>
    </div>
    <p v-if="!dom" class="grid h-full place-items-center text-[12px] text-mute-2">Not enough data yet</p>
  </div>
</template>
