<script setup lang="ts">
/**
 * One marker on the shared Progress time axis: a step line (thresholds), a
 * monthly line (x at fixed HR, working pace…) or a weekly line (CTL, RHR),
 * with "then → now" for the window and the annotation layer. Up is always
 * better: pace-like series (`better: 'lower'`) draw inverted.
 */
import type { Annotation, PhaseBand } from '~~/shared/progress'
import { dayMs, fmtDay, fmtMonth, markersOn, markerText, monthTicks, niceRange, TIP_CLASS, tipStyle, toMs, type SmallSeries } from './format'


const props = withDefaults(
  defineProps<{
    title: string
    series: SmallSeries[]
    from: string
    to: string
    format: (v: number) => string
    better: 'higher' | 'lower'
    markers?: Annotation[]
    phases?: PhaseBand[]
    empty?: string
    /** Minimum change shown as a change rather than "steady". */
    epsilon?: number
    note?: string
    /** Glossary key: the title becomes a <MetricTerm> explainer. */
    term?: string
  }>(),
  { markers: () => [], phases: () => [], empty: 'Not enough data yet', epsilon: 0, note: '', term: undefined },
)

const root = ref<HTMLElement | null>(null)
const W = useChartWidth(root, 320)
const H = 132
const PAD_L = 8
const PAD_R = 40
const TOP = 22
const BOTTOM = H - 16

/** Points inside the window, plus the step value carried in at `from`. */
const visible = computed(() =>
  props.series.map((s) => {
    const pts = [...s.points].sort((a, b) => a.date.localeCompare(b.date))
    const inWin = pts.filter((p) => p.date >= props.from && p.date <= props.to)
    if (s.kind === 'step') {
      const before = pts.filter((p) => p.date < props.from).pop()
      const out = before ? [{ date: props.from, value: before.value }, ...inWin] : inWin
      const last = out[out.length - 1]
      if (last && last.date < props.to) out.push({ date: props.to, value: last.value })
      return { ...s, pts: out, real: inWin.length + (before ? 1 : 0) }
    }
    return { ...s, pts: inWin, real: inWin.length }
  }),
)

const primary = computed(() => visible.value.find((s) => s.primary) ?? visible.value[0])
// A step line with one stored value and nothing before the window is a dot, not a chart.
const hasData = computed(() => visible.value.some((s) => (s.kind === 'step' ? s.pts.length >= 2 && s.pts[0]!.date < s.pts[s.pts.length - 1]!.date : s.pts.length >= 2)))

const delta = computed(() => {
  const s = primary.value
  if (!s || s.pts.length < 1) return null
  const then = s.pts[0]!
  const now = s.pts[s.pts.length - 1]!
  const d = now.value - then.value
  const improved = props.better === 'higher' ? d > props.epsilon : d < -props.epsilon
  const worse = props.better === 'higher' ? d < -props.epsilon : d > props.epsilon
  return { then, now, d, tone: improved ? 'positive' : worse ? 'warn' : 'mute', single: s.kind === 'step' ? s.real <= 1 && s.pts.length <= 2 && then.value === now.value : s.pts.length < 2 }
})

const chart = computed(() => {
  if (!hasData.value) return null
  const t0 = toMs(props.from)
  const t1 = Math.max(t0 + dayMs, toMs(props.to))
  const xOf = (iso: string) => PAD_L + ((toMs(iso) - t0) / (t1 - t0)) * (W.value - PAD_L - PAD_R)
  const vals = visible.value.flatMap((s) => s.pts.map((p) => p.value))
  const [lo, hi] = niceRange(Math.min(...vals), Math.max(...vals), 0.15)
  const yOf = (v: number) => {
    const f = (v - lo) / (hi - lo)
    return props.better === 'higher' ? BOTTOM - f * (BOTTOM - TOP) : TOP + f * (BOTTOM - TOP)
  }
  const lines = visible.value.map((s) => {
    let d = ''
    s.pts.forEach((p, i) => {
      const x = xOf(p.date)
      const y = yOf(p.value)
      if (i === 0) d = `M${x.toFixed(1)},${y.toFixed(1)}`
      else if (s.kind === 'step') d += ` H${x.toFixed(1)} V${y.toFixed(1)}`
      else d += ` L${x.toFixed(1)},${y.toFixed(1)}`
    })
    const dots = s.kind === 'line' ? s.pts.map((p) => ({ x: xOf(p.date), y: yOf(p.value), p })) : []
    const steps = s.kind === 'step' ? s.pts.slice(0, -1).filter((p, i) => i > 0 || p.date > props.from).map((p) => ({ x: xOf(p.date), y: yOf(p.value), p })) : []
    return { ...s, d, dots, steps }
  })
  const ticks = [lo + (hi - lo) * 0.15, lo + (hi - lo) * 0.85].map((v) => ({ v, y: yOf(v) }))
  const months = monthTicks(props.from, props.to, 4).map((d) => ({ x: xOf(d), label: fmtMonth(d) }))
  return { xOf, yOf, lines, ticks, months }
})

/** Axis ticks drop the unit (the title and readout carry it) so they fit the margin. */
const tick = (v: number) => props.format(v).replace(/\/km|\/100 ?m| bpm| W$/g, '')

const pinned = ref<Annotation | null>(null)
const pinnedX = ref(0)
function onMarker(v: { marker: Annotation; x: number } | null) {
  pinned.value = v?.marker ?? null
  if (v) pinnedX.value = v.x
}
const hoverNotes = computed(() => {
  const list = hover.value ? markersOn(props.markers, hover.value.date) : []
  const p = pinned.value
  if (p && !list.some((m) => m.date === p.date && m.label === p.label)) list.unshift(p)
  return list
})
const hover = ref<{ x: number; rows: Array<{ label: string; value: string; color: string }>; date: string } | null>(null)
function onMove(evt: MouseEvent) {
  const c = chart.value
  if (!c) return
  const r = (evt.currentTarget as SVGElement).getBoundingClientRect()
  const x = ((evt.clientX - r.left) / r.width) * W.value
  const t = toMs(props.from) + ((x - PAD_L) / (W.value - PAD_L - PAD_R)) * (toMs(props.to) - toMs(props.from))
  const date = new Date(Math.max(toMs(props.from), Math.min(toMs(props.to), t))).toISOString().slice(0, 10)
  const rows = visible.value.map((s) => {
    let v: number | null = null
    if (s.kind === 'step') {
      for (const p of s.pts) if (p.date <= date) v = p.value
    } else {
      let best = Infinity
      for (const p of s.pts) {
        const d = Math.abs(toMs(p.date) - toMs(date))
        if (d < best && d < 25 * dayMs) {
          best = d
          v = p.value
        }
      }
    }
    return { label: s.label, value: v === null ? '—' : props.format(v), color: s.color }
  })
  hover.value = { x: c.xOf(date), rows, date }
}
</script>

<template>
  <div ref="root" class="min-w-0">
    <div class="flex items-start justify-between gap-2 mb-1">
      <div class="min-w-0">
        <div class="text-[12.5px] font-semibold leading-tight"><MetricTerm v-if="term" :k="term">{{ title }}</MetricTerm><template v-else>{{ title }}</template></div>
        <div v-if="delta && !delta.single" class="text-[11px] font-mono text-mute mt-0.5 tnum">
          {{ format(delta.then.value) }} → <span class="text-ink font-bold">{{ format(delta.now.value) }}</span>
        </div>
        <div v-else-if="delta" class="text-[11px] font-mono text-mute mt-0.5 tnum">
          <span class="text-ink font-bold">{{ format(delta.now.value) }}</span> · only one value so far
        </div>
      </div>
      <span
        v-if="delta && !delta.single"
        class="shrink-0 text-[10.5px] font-mono uppercase tracking-mono px-1.5 py-0.5 rounded-full"
        :class="delta.tone === 'positive' ? 'bg-positive-soft text-positive' : delta.tone === 'warn' ? 'bg-warn-soft text-warn' : 'bg-line/60 text-mute'"
      >
        {{ delta.tone === 'positive' ? '▲ better' : delta.tone === 'warn' ? '▼ worse' : 'steady' }}
      </span>
    </div>

    <div v-if="chart" class="relative">
      <svg :viewBox="`0 0 ${W} ${H}`" class="w-full h-auto" role="img" :aria-label="`${title}${delta ? `: ${format(delta.then.value)} to ${format(delta.now.value)}` : ''}`" @mousemove="onMove" @mouseleave="hover = null">
        <line v-for="t in chart.ticks" :key="t.v" :x1="PAD_L" :x2="W - PAD_R" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" opacity="0.6" />
        <text v-for="t in chart.ticks" :key="`l${t.v}`" :x="W - PAD_R + 5" :y="t.y + 3" fill="var(--mute-2)" class="sm-tick">{{ tick(t.v) }}</text>
        <line :x1="PAD_L" :x2="W - PAD_R" :y1="BOTTOM" :y2="BOTTOM" stroke="var(--line)" stroke-width="1" />
        <text v-for="m in chart.months" :key="m.label" :x="m.x" :y="H - 4" text-anchor="middle" fill="var(--mute-2)" class="sm-tick">{{ m.label }}</text>

        <ProgressTimelineMarkers :markers="markers" :phases="phases" :x-of="chart.xOf" :from="from" :to="to" :top="2" :bottom="BOTTOM" :left="PAD_L" :right="W - PAD_R" @hover="onMarker" />

        <g v-for="l in chart.lines" :key="l.id">
          <path :d="l.d" fill="none" :stroke="l.color" :stroke-width="l.primary ? 2 : 1.5" stroke-linejoin="round" stroke-linecap="round" :opacity="l.primary ? 1 : 0.85" />
          <circle v-for="(dt, i) in l.dots" :key="i" :cx="dt.x" :cy="dt.y" r="2.6" :fill="l.color" stroke="var(--surface)" stroke-width="1.2" />
          <circle v-for="(st, i) in l.steps" :key="`s${i}`" :cx="st.x" :cy="st.y" r="2.4" fill="var(--surface)" :stroke="l.color" stroke-width="1.4" />
        </g>
        <line v-if="hover" :x1="hover.x" :x2="hover.x" :y1="TOP" :y2="BOTTOM" stroke="var(--ink)" stroke-width="1" opacity="0.25" pointer-events="none" />
      </svg>
      <div v-if="hover || pinned" :class="TIP_CLASS" :style="tipStyle(((hover?.x ?? pinnedX) / W) * 100, '24px')" role="status">
        <div v-for="(m, i) in hoverNotes" :key="`${m.date}-${i}`" class="mb-1 pb-1 border-b border-line/70 text-ink break-words"><span class="text-accent mr-1">●</span>{{ markerText(m) }}</div>
        <div v-if="hover" class="text-mute uppercase tracking-mono mb-1">{{ fmtDay(hover.date) }}</div>
        <div v-for="r in hover?.rows ?? []" :key="r.label" class="flex items-center justify-between gap-3">
          <span class="flex items-center gap-1 text-mute"><span class="w-2 h-[2px] rounded" :style="{ background: r.color }" />{{ r.label }}</span>
          <span class="text-ink tnum">{{ r.value }}</span>
        </div>
      </div>
      <div v-if="series.length > 1" class="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-[10.5px] font-mono text-mute">
        <span v-for="s in series" :key="s.id" class="flex items-center gap-1"><span class="w-2.5 h-[2px] rounded" :style="{ background: s.color }" />{{ s.label }}</span>
      </div>
      <p v-if="note" class="text-[10.5px] font-mono text-mute-2 mt-1">{{ note }}</p>
    </div>
    <div v-else class="h-[92px] flex items-center justify-center text-center px-3 text-[11px] font-mono uppercase tracking-mono text-mute-2 border border-dashed border-line rounded-card-tight">
      {{ delta ? 'The line starts when this value changes' : empty }}
    </div>
  </div>
</template>

<style scoped>
.sm-tick {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
}
</style>
