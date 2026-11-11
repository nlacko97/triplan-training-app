<script setup lang="ts">
import { insightConfidence } from '~~/shared/health'
/**
 * Per-metric trend panel. One metric at a time (selector chips), one of four
 * windows (7 / 30 / 90 / 365 d). Chart: 7-day rolling mean (line), daily
 * readings (faint dots), baseline band (mean ± 0.75 SD), crosshair tooltip.
 * Numbers beneath: current vs previous period, trend verdict (Mann-Kendall),
 * personal range (p10–p90), best / worst day. Method is documented in
 * server/services/health/trends.ts and in the footnote.
 */
import type { MetricTrend, TrendMetricKey, TrendWindow } from '~~/shared/health'
import { dateParts, fmtNum, fmtSigned } from './healthFormat'

const props = defineProps<{ trends: MetricTrend[] }>()

const COLORS: Record<TrendMetricKey, string> = {
  hrv: 'var(--positive)',
  rhr: 'var(--accent)',
  sleepSec: 'var(--sport-swim)',
  sleepScore: 'var(--sport-swim)',
  weightKg: 'var(--ink)',
  vo2max: 'var(--sport-bike)',
  ctl: 'var(--sport-bike)',
  atl: 'var(--warn)',
}

const key = ref<TrendMetricKey>('hrv')
const winDays = ref<7 | 30 | 90 | 365>(90)
const hover = ref<number | null>(null)

const metric = computed(() => props.trends.find((t) => t.key === key.value) ?? props.trends[0] ?? null)
const win = computed<TrendWindow | null>(() => metric.value?.windows.find((w) => w.days === winDays.value) ?? null)
const color = computed(() => (metric.value ? COLORS[metric.value.key] : 'var(--ink)'))

watch(
  () => props.trends,
  (t) => {
    if (!t.some((m) => m.key === key.value) && t[0]) key.value = t[0].key
  },
  { immediate: true },
)

const W = 640
const H = 220
const PL = 38
const PR = 10
const PT = 12
const PB = 24

const chart = computed(() => {
  const w = win.value
  if (!w) return null
  const pts = w.points
  const vals = pts.flatMap((p) => [p.value, p.rolling]).filter((v): v is number => v !== null)
  if (vals.length < 3) return null
  const extra = [w.bandLow, w.bandHigh].filter((v): v is number => v !== null)
  const lo0 = Math.min(...vals, ...extra)
  const hi0 = Math.max(...vals, ...extra)
  const pad = (hi0 - lo0) * 0.1 || 1
  const lo = lo0 - pad
  const hi = hi0 + pad
  const n = pts.length
  const x = (i: number) => PL + ((W - PL - PR) * i) / Math.max(1, n - 1)
  const y = (v: number) => PT + (H - PT - PB) * (1 - (v - lo) / (hi - lo))
  const roll = pts
    .map((p, i) => (p.rolling === null ? null : `${x(i).toFixed(1)},${y(p.rolling).toFixed(1)}`))
    .filter((s): s is string => s !== null)
  // Break the line at gaps so missing weeks don't draw a false straight run.
  let d = ''
  let pen = false
  pts.forEach((p, i) => {
    if (p.rolling === null) {
      pen = false
      return
    }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.rolling).toFixed(1)} `
    pen = true
  })
  const ticks = [0, 0.5, 1].map((f) => lo + (hi - lo) * f)
  const xl = [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i)
  return {
    d,
    dots: n <= 120 ? pts.map((p, i) => (p.value === null ? null : { cx: x(i), cy: y(p.value) })).filter((p) => p !== null) : [],
    band: w.bandLow !== null && w.bandHigh !== null ? { y1: y(w.bandHigh), y2: y(w.bandLow) } : null,
    ticks: ticks.map((v) => ({ v, y: y(v) })),
    xl: xl.map((i) => ({ i, x: x(i), label: dateParts(pts[i]!.date).short, anchor: i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' })),
    x,
    y,
    n,
    hasRoll: roll.length > 1,
  }
})

function onMove(e: MouseEvent | PointerEvent) {
  const c = chart.value
  if (!c) return
  const el = e.currentTarget as SVGElement
  const r = el.getBoundingClientRect()
  const px = ((e.clientX - r.left) / r.width) * W
  const i = Math.round(((px - PL) / (W - PL - PR)) * (c.n - 1))
  hover.value = Math.max(0, Math.min(c.n - 1, i))
}

const hp = computed(() => {
  if (hover.value === null || !win.value || !chart.value) return null
  const p = win.value.points[hover.value]!
  return { ...p, left: (chart.value.x(hover.value) / W) * 100, cy: p.rolling !== null ? chart.value.y(p.rolling) : p.value !== null ? chart.value.y(p.value) : null }
})

const dec = computed(() => metric.value?.decimals ?? 0)
const unit = computed(() => metric.value?.unit ?? '')
const deltaColor = computed(() => {
  const f = win.value?.favourable
  return f === true ? 'var(--positive)' : f === false ? 'var(--warn)' : 'var(--mute)'
})
const verdict = computed(() => {
  const w = win.value
  if (!w) return ''
  if (w.n < 3) return 'Not enough readings'
  if (w.direction === 'flat') return w.days === 7 ? 'Within normal range' : 'No clear trend'
  return w.direction === 'up' ? 'Rising' : 'Falling'
})
const verdictDetail = computed(() => {
  const w = win.value
  if (!w) return ''
  if (w.days === 7) return 'Compared with the 60 days before (±0.75 SD)'
  // Plain words first; the statistic stays in the footnote (and the tooltip).
  if (w.mkZ === null) return 'Needs 8+ readings'
  return w.significant ? `${insightConfidence({ z: w.mkZ })} · ${w.n} readings` : `could be noise · ${w.n} readings`
})
</script>

<template>
  <UiCard padding="p-4 md:p-6" data-testid="trend-panel">
    <div class="flex items-center justify-between gap-3 mb-3 flex-wrap">
      <UiMonoLabel>Metric trends</UiMonoLabel>
      <div class="inline-flex p-0.5 rounded-card-tight border border-line bg-bg" role="tablist" aria-label="Window">
        <button
          v-for="d in ([7, 30, 90, 365] as const)"
          :key="d"
          type="button"
          role="tab"
          :aria-selected="winDays === d"
          class="px-2.5 py-1 rounded-[12px] text-[11px] font-mono uppercase tracking-mono transition"
          :class="winDays === d ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          @click="winDays = d"
        >
          {{ d === 365 ? '1y' : `${d}d` }}
        </button>
      </div>
    </div>

    <!-- Metric selector (scrolls inside its own container) -->
    <div class="-mx-1 px-1 overflow-x-auto no-scrollbar mb-4">
      <div class="flex gap-1.5 w-max" role="tablist" aria-label="Metric">
        <button
          v-for="t in trends"
          :key="t.key"
          type="button"
          role="tab"
          :aria-selected="key === t.key"
          class="px-3 py-1.5 rounded-full text-[11.5px] border transition whitespace-nowrap"
          :class="key === t.key ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink hover:border-ink'"
          @click="key = t.key"
        >
          {{ t.label }}
        </button>
      </div>
    </div>

    <template v-if="metric && win">
      <div class="flex items-end justify-between gap-4 mb-2 flex-wrap">
        <div class="flex items-baseline gap-2">
          <span class="font-display font-extrabold text-[36px] leading-none tnum" :style="{ color }">{{ fmtNum(win.mean, dec) }}</span>
          <span class="text-[11px] font-mono text-mute-2">{{ unit }} · {{ winDays }}d avg</span>
        </div>
        <div v-if="win.deltaAbs !== null" class="text-[12px] font-mono tnum" :style="{ color: deltaColor }">
          {{ fmtSigned(win.deltaAbs, dec === 0 ? 1 : dec) }} {{ unit }}
          <span v-if="win.deltaPct !== null">({{ fmtSigned(win.deltaPct, 1) }}%)</span>
          <span class="text-mute-2"> vs previous {{ winDays }}d</span>
        </div>
      </div>

      <div v-if="chart" class="relative">
        <svg
          :viewBox="`0 0 ${W} ${H}`"
          class="w-full h-auto touch-pan-y select-none"
          role="img"
          :aria-label="`${metric.label} over the last ${winDays} days, ${win.n} readings`"
          @pointermove="onMove"
          @pointerleave="hover = null"
        >
          <g v-for="t in chart.ticks" :key="t.v">
            <line :x1="PL" :x2="W - PR" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" />
            <text :x="PL - 6" :y="t.y + 3" text-anchor="end" fill="var(--mute-2)" class="font-mono" style="font-size: 9px">{{ t.v.toFixed(dec) }}</text>
          </g>
          <rect
            v-if="chart.band"
            :x="PL"
            :y="chart.band.y1"
            :width="W - PL - PR"
            :height="Math.max(0, chart.band.y2 - chart.band.y1)"
            :fill="color"
            fill-opacity="0.09"
          />
          <circle v-for="(p, i) in chart.dots" :key="i" :cx="p!.cx" :cy="p!.cy" r="1.8" :fill="color" fill-opacity="0.35" />
          <path :d="chart.d" fill="none" :stroke="color" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          <text v-for="l in chart.xl" :key="l.i" :x="l.x" :y="H - 6" :text-anchor="l.anchor" fill="var(--mute-2)" class="font-mono" style="font-size: 9px">{{ l.label }}</text>
          <template v-if="hp && hover !== null">
            <line :x1="chart.x(hover)" :x2="chart.x(hover)" :y1="PT" :y2="H - PB" stroke="var(--mute-2)" stroke-width="1" stroke-dasharray="3 3" />
            <circle v-if="hp.cy !== null" :cx="chart.x(hover)" :cy="hp.cy" r="4" :fill="color" stroke="var(--surface)" stroke-width="2" />
          </template>
        </svg>
        <div
          v-if="hp"
          class="absolute top-0 pointer-events-none -translate-x-1/2 card-tight px-2.5 py-1.5 shadow-soft text-[11px] font-mono whitespace-nowrap z-10"
          :style="{ left: `clamp(60px, ${hp.left}%, calc(100% - 60px))` }"
        >
          <div class="text-mute-2">{{ dateParts(hp.date).full.replace(/, \d{4}$/, '') }}</div>
          <div class="text-ink tnum">{{ hp.value !== null ? `${hp.value.toFixed(dec)} ${unit}` : 'no reading' }}</div>
          <div v-if="hp.rolling !== null" class="text-mute tnum">7d avg {{ hp.rolling.toFixed(dec) }}</div>
        </div>
        <div class="flex items-center gap-4 mt-1 text-[11px] font-mono uppercase tracking-mono text-mute flex-wrap">
          <span class="flex items-center gap-1.5"><span class="w-3 h-[2px] inline-block rounded" :style="{ background: color }" />7-day avg</span>
          <span v-if="chart.dots.length" class="flex items-center gap-1.5"><span class="w-1.5 h-1.5 inline-block rounded-full opacity-40" :style="{ background: color }" />Daily</span>
          <span v-if="chart.band" class="flex items-center gap-1.5"><span class="w-3 h-[6px] inline-block rounded-sm opacity-20" :style="{ background: color }" />Baseline ± 0.75 SD</span>
        </div>
      </div>
      <div v-else class="py-10 text-center text-[12px] font-mono uppercase tracking-mono text-mute-2">Not enough readings in this window</div>

      <dl class="grid grid-cols-2 md:grid-cols-4 gap-x-5 gap-y-4 mt-5 pt-4 border-t border-line">
        <div>
          <dt class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Trend</dt>
          <dd class="text-[13px] font-medium" :style="{ color: win.significant ? deltaColor : 'var(--ink)' }">{{ verdict }}</dd>
          <dd class="text-[11px] font-mono text-mute-2 mt-0.5" :title="win?.mkZ != null ? `Mann-Kendall Z = ${win.mkZ}` : undefined">{{ verdictDetail }}</dd>
        </div>
        <div>
          <dt class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Personal range</dt>
          <dd class="text-[13px] font-mono tnum">{{ win.p10 !== null ? `${fmtNum(win.p10, dec)} – ${fmtNum(win.p90, dec)}` : '—' }} <span class="text-mute-2 text-[11px]">{{ unit }}</span></dd>
          <dd class="text-[11px] font-mono text-mute-2 mt-0.5">p10 – p90 · n={{ win.n }}</dd>
        </div>
        <div>
          <dt class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Best day</dt>
          <dd v-if="win.best" class="text-[13px] font-mono tnum">{{ win.best.value.toFixed(dec) }} <span class="text-mute-2 text-[11px]">{{ unit }}</span></dd>
          <dd v-else class="text-[13px] text-mute-2">—</dd>
          <dd v-if="win.best" class="text-[11px] font-mono text-mute-2 mt-0.5">{{ dateParts(win.best.date).short }}</dd>
        </div>
        <div>
          <dt class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Worst day</dt>
          <dd v-if="win.worst" class="text-[13px] font-mono tnum">{{ win.worst.value.toFixed(dec) }} <span class="text-mute-2 text-[11px]">{{ unit }}</span></dd>
          <dd v-else class="text-[13px] text-mute-2">—</dd>
          <dd v-if="win.worst" class="text-[11px] font-mono text-mute-2 mt-0.5">{{ dateParts(win.worst.date).short }}</dd>
        </div>
      </dl>
      <p class="text-[11px] text-mute-2 mt-4 leading-relaxed">
        Trend = Mann-Kendall test on the window's readings (95% confidence, 8+ readings; the 7-day view instead requires the change to exceed 0.75 SD of the prior 60 days). The shaded band is baseline mean ± 0.75 SD — the prior 60 days for 7d/30d views, the window itself for 90d/1y.
      </p>
    </template>
  </UiCard>
</template>

<style scoped>
.no-scrollbar {
  scrollbar-width: none;
}
.no-scrollbar::-webkit-scrollbar {
  display: none;
}
</style>
