<script setup lang="ts">
/**
 * Curves through time for one sport:
 *   - mean-max curve on a log duration (or distance) axis: this season, last
 *     season and all time, with the gap between this season and all time shaded;
 *   - heatmap: months across, durations down, colour = % of the all-time best
 *     (one hue, light → dark), so you can see which systems you've trained.
 */
import type { CurveSet } from '~~/shared/progress'
import { clock, fmtMonth, TIP_CLASS, tipStyle } from './format'

const props = defineProps<{ set: CurveSet; from: string; to: string }>()
const color = computed(() => sportColor(props.set.sport))
const run = computed(() => props.set.sport === 'run')

const xLabel = (x: number) => {
  if (run.value) {
    if (Math.abs(x - 1609.34) < 1) return '1 mi'
    if (Math.abs(x - 21097.5) < 1) return 'HM'
    return x >= 1000 ? `${x / 1000}k` : `${x}m`
  }
  if (x < 60) return `${x}s`
  if (x < 3600) return `${x / 60}′`
  return x % 3600 === 0 ? `${x / 3600}h` : `${(x / 3600).toFixed(1)}h`
}
/** Run curve values are times for a distance: show and plot them as pace. */
const shown = (x: number, v: number | null) => (v === null ? null : run.value ? v / (x / 1000) : v)
const fmtVal = (x: number, v: number | null) => {
  const s = shown(x, v)
  if (s === null) return '—'
  return run.value ? `${clock(s)}/km` : `${Math.round(s)} W`
}

const root = ref<HTMLElement | null>(null)
const W = useChartWidth(root, 640)

/** Greedy: keep labels at least `gap` apart, always keeping the last one. */
function thinLabels<T extends { x: number }>(ls: T[], gap: number): T[] {
  const out: T[] = []
  for (const l of ls) if (!out.length || l.x - out[out.length - 1]!.x >= gap) out.push(l)
  const last = ls[ls.length - 1]
  if (last && out[out.length - 1] !== last) {
    while (out.length && last.x - out[out.length - 1]!.x < gap) out.pop()
    out.push(last)
  }
  return out
}
const H = 230
const PAD_L = 40
const PAD_R = 16
const TOP = 12
const BOTTOM = H - 22

const curve = computed(() => {
  const xs = props.set.xs
  const lx = xs.map((x) => Math.log(x))
  const xOf = (i: number) => PAD_L + ((lx[i]! - lx[0]!) / Math.max(1e-9, lx[lx.length - 1]! - lx[0]!)) * (W.value - PAD_L - PAD_R)
  const vals = props.set.lines.flatMap((l) => l.values.map((v, i) => shown(xs[i]!, v))).filter((v): v is number => v !== null)
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  // Log y for power (5 s sprint vs 2 h endurance spans 5×); linear pace for runs.
  const tf = (v: number) => (run.value ? v : Math.log(v))
  const a = tf(lo) - (tf(hi) - tf(lo)) * 0.06
  const b = tf(hi) + (tf(hi) - tf(lo)) * 0.06
  const yOf = (v: number) => {
    const f = (tf(v) - a) / (b - a)
    return run.value ? TOP + f * (BOTTOM - TOP) : BOTTOM - f * (BOTTOM - TOP)
  }
  const path = (values: Array<number | null>) => {
    let d = ''
    let pen = false
    values.forEach((v, i) => {
      const s = shown(xs[i]!, v)
      if (s === null) {
        pen = false
        return
      }
      d += `${pen ? 'L' : 'M'}${xOf(i).toFixed(1)},${yOf(s).toFixed(1)} `
      pen = true
    })
    return d
  }
  const season = props.set.lines.find((l) => l.id === 'season')!
  const all = props.set.lines.find((l) => l.id === 'allTime')!
  const last = props.set.lines.find((l) => l.id === 'lastSeason')!
  // Gap polygon: all-time along, then this season back (only where both exist).
  const idx = xs.map((_, i) => i).filter((i) => season.values[i] !== null && all.values[i] !== null)
  const gap = idx.length >= 2
    ? `M${idx.map((i) => `${xOf(i).toFixed(1)},${yOf(shown(xs[i]!, all.values[i]!)!).toFixed(1)}`).join(' L')} L${[...idx].reverse().map((i) => `${xOf(i).toFixed(1)},${yOf(shown(xs[i]!, season.values[i]!)!).toFixed(1)}`).join(' L')} Z`
    : ''
  const ticks = (() => {
    const out: number[] = []
    const n = 4
    for (let k = 0; k <= n; k++) {
      const t = a + ((b - a) * k) / n
      out.push(run.value ? t : Math.exp(t))
    }
    return out.map((v) => ({ v, y: yOf(v), label: run.value ? clock(v) : `${Math.round(v)}` }))
  })()
  return {
    xOf,
    yOf,
    season: { d: path(season.values), line: season },
    last: { d: path(last.values), line: last },
    all: { d: path(all.values), line: all },
    gap,
    ticks,
    // Thin labels that would collide on a phone (log spacing bunches the long end).
    labels: thinLabels(xs.map((x, i) => ({ x: xOf(i), label: xLabel(x) })), 30),
    seasonDots: xs.map((x, i) => ({ i, v: shown(x, season.values[i]!) })).filter((p) => p.v !== null).map((p) => ({ x: xOf(p.i), y: yOf(p.v!) })),
  }
})

const hoverI = ref<number | null>(null)
function onMove(evt: MouseEvent) {
  const r = (evt.currentTarget as SVGElement).getBoundingClientRect()
  const x = ((evt.clientX - r.left) / r.width) * W.value
  let best = 0
  let d = Infinity
  props.set.xs.forEach((_, i) => {
    const dd = Math.abs(curve.value.xOf(i) - x)
    if (dd < d) {
      d = dd
      best = i
    }
  })
  hoverI.value = best
}
const hoverRows = computed(() => {
  const i = hoverI.value
  if (i === null) return null
  const x = props.set.xs[i]!
  const all = props.set.lines.find((l) => l.id === 'allTime')!.values[i]!
  return {
    x: curve.value.xOf(i),
    title: xLabel(x),
    rows: props.set.lines.map((l) => {
      const v = l.values[i]!
      const pct = v !== null && all ? Math.round((props.set.sport === 'bike' ? v / all : all / v) * 100) : null
      return { label: l.label, value: fmtVal(x, v), pct: l.id === 'allTime' ? null : pct }
    }),
  }
})

/* ── heatmap ── */
const heat = computed(() => props.set.heat.filter((h) => `${h.month}-31` >= props.from && `${h.month}-01` <= props.to))
const HW = W
const HPAD_L = 44
const HPAD_T = 14
const cellH = 16
const heatH = computed(() => HPAD_T + props.set.xs.length * cellH + 4)
const cellW = computed(() => (HW.value - HPAD_L - 4) / Math.max(1, heat.value.length))
const heatOpacity = (pct: number | null) => (pct === null ? 0 : pct < 70 ? 0.06 : 0.12 + ((pct - 70) / 30) * 0.88)
const hoverCell = ref<{ m: number; i: number } | null>(null)
const hoverCellInfo = computed(() => {
  const h = hoverCell.value
  if (!h) return null
  const row = heat.value[h.m]
  if (!row) return null
  const x = props.set.xs[h.i]!
  return { month: fmtMonth(`${row.month}-01`), dur: xLabel(x), value: fmtVal(x, row.values[h.i]!), pct: row.pct[h.i], left: ((HPAD_L + (h.m + 0.5) * cellW.value) / HW.value) * 100 }
})
const monthLabelEvery = computed(() => Math.max(1, Math.ceil(48 / Math.max(1, cellW.value))))
</script>

<template>
  <div ref="root">
    <div class="relative">
      <svg :viewBox="`0 0 ${W} ${H}`" class="w-full h-auto" role="img" :aria-label="`${run ? 'Pace' : 'Power'} curve: this season, last season and all time`" @mousemove="onMove" @mouseleave="hoverI = null">
        <line v-for="t in curve.ticks" :key="t.label" :x1="PAD_L" :x2="W - PAD_R" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" opacity="0.55" />
        <text v-for="t in curve.ticks" :key="`l${t.label}`" :x="PAD_L - 6" :y="t.y + 3" text-anchor="end" fill="var(--mute-2)" class="cc-tick">{{ t.label }}</text>
        <text v-for="l in curve.labels" :key="l.label" :x="l.x" :y="H - 6" text-anchor="middle" fill="var(--mute-2)" class="cc-tick">{{ l.label }}</text>

        <path v-if="curve.gap" :d="curve.gap" :fill="color" fill-opacity="0.12" />
        <path :d="curve.last.d" fill="none" stroke="var(--mute)" stroke-width="1.5" stroke-linejoin="round" />
        <path :d="curve.all.d" fill="none" stroke="var(--ink)" stroke-width="1" stroke-linejoin="round" opacity="0.7" />
        <path :d="curve.season.d" fill="none" :stroke="color" stroke-width="2.25" stroke-linejoin="round" />
        <circle v-for="(d, i) in curve.seasonDots" :key="i" :cx="d.x" :cy="d.y" r="3" :fill="color" stroke="var(--surface)" stroke-width="1.5" />
        <line v-if="hoverRows" :x1="hoverRows.x" :x2="hoverRows.x" :y1="TOP" :y2="BOTTOM" stroke="var(--ink)" stroke-width="1" opacity="0.25" pointer-events="none" />
      </svg>
      <div v-if="hoverRows" :class="TIP_CLASS" :style="tipStyle((hoverRows.x / W) * 100, '8px')">
        <div class="text-mute uppercase tracking-mono mb-1">Best {{ hoverRows.title }}</div>
        <div v-for="r in hoverRows.rows" :key="r.label" class="flex justify-between gap-3">
          <span class="text-mute">{{ r.label }}</span>
          <span class="text-ink tnum">{{ r.value }}<span v-if="r.pct !== null" class="text-mute-2"> · {{ r.pct }}%</span></span>
        </div>
      </div>
    </div>
    <ul class="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-[10.5px] font-mono text-mute">
      <li class="flex items-center gap-1.5"><span class="w-4 h-[2.5px] rounded" :style="{ background: color }" />{{ set.lines[0]!.label }}</li>
      <li class="flex items-center gap-1.5"><span class="w-4 h-[2px] rounded bg-mute" />{{ set.lines[1]!.label }}</li>
      <li class="flex items-center gap-1.5"><span class="w-4 h-[1.5px] rounded bg-ink" />All time</li>
      <li class="flex items-center gap-1.5"><span class="w-4 h-2 rounded-sm" :style="{ background: color, opacity: 0.2 }" />Gap to your best</li>
    </ul>

    <div v-if="heat.length" class="mt-5">
      <div class="flex items-end justify-between gap-3 flex-wrap mb-1">
        <div class="text-[12.5px] font-semibold">Month by month, % of your all-time best</div>
        <div class="flex items-center gap-1.5 text-[10px] font-mono text-mute">
          <span>≤70%</span>
          <span class="flex h-2 w-24 overflow-hidden rounded-sm">
            <span v-for="k in 6" :key="k" class="flex-1" :style="{ background: color, opacity: heatOpacity(70 + (k - 1) * 6) }" />
          </span>
          <span>100%</span>
        </div>
      </div>
      <div class="relative">
        <svg :viewBox="`0 0 ${HW} ${heatH + 14}`" class="w-full h-auto" role="img" aria-label="Heatmap of monthly bests as a share of all-time best" @mouseleave="hoverCell = null">
          <text v-for="(x, i) in set.xs" :key="`r${x}`" :x="HPAD_L - 6" :y="HPAD_T + i * cellH + cellH / 2 + 3" text-anchor="end" fill="var(--mute-2)" class="cc-tick">{{ xLabel(x) }}</text>
          <g v-for="(row, m) in heat" :key="row.month">
            <rect
              v-for="(p, i) in row.pct"
              :key="i"
              :x="HPAD_L + m * cellW + 1"
              :y="HPAD_T + i * cellH + 1"
              :width="Math.max(1, cellW - 2)"
              :height="cellH - 2"
              rx="2"
              :fill="p === null ? 'var(--line)' : color"
              :fill-opacity="p === null ? 0.35 : heatOpacity(p)"
              :stroke="p !== null && p >= 99.5 ? 'var(--ink)' : 'none'"
              stroke-width="1"
              @mouseenter="hoverCell = { m, i }"
            />
            <text v-if="m % monthLabelEvery === 0 && HPAD_L + m * cellW + cellW / 2 + 22 <= HW" :x="HPAD_L + m * cellW + cellW / 2" :y="HPAD_T - 4" text-anchor="middle" fill="var(--mute-2)" class="cc-tick">{{ fmtMonth(`${row.month}-01`) }}</text>
          </g>
          <text :x="HPAD_L" :y="heatH + 10" fill="var(--mute-2)" class="cc-tick">outlined = an all-time best that month</text>
        </svg>
        <div v-if="hoverCellInfo" :class="TIP_CLASS" :style="tipStyle(hoverCellInfo.left, '0px')">
          <div class="text-mute uppercase tracking-mono">{{ hoverCellInfo.month }} · {{ hoverCellInfo.dur }}</div>
          <div class="text-ink tnum">{{ hoverCellInfo.value }}<span v-if="hoverCellInfo.pct !== null" class="text-mute"> · {{ hoverCellInfo.pct }}% of best</span></div>
        </div>
      </div>
    </div>
    <p class="text-[10.5px] font-mono text-mute-2 mt-2">{{ set.source }}</p>
  </div>
</template>

<style scoped>
.cc-tick {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
</style>
