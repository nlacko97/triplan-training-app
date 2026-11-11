<script setup lang="ts">
/**
 * "In your data" for Fitness, fatigue and form: the owner's last 12 weeks.
 * Two panels on one time axis (never a dual axis): fitness + fatigue, then
 * form with TriPlan's −10…−30 "productive" band. Hover/tap shows the day.
 */
import type { ApiLearnFitness } from '~~/shared/learn/yourData'
import { formReading } from '~~/shared/learn/yourData'
import { fmtDay, niceTicks, pathOf, signed, useElementWidth } from './chart'

const emit = defineEmits<{ state: ['loading' | 'ready' | 'empty' | 'error'] }>()
const data = ref<ApiLearnFitness | null>(null)

onMounted(async () => {
  emit('state', 'loading')
  try {
    data.value = await $fetch<ApiLearnFitness>('/api/learn/data/fitness')
    emit('state', data.value.points.length >= 14 ? 'ready' : 'empty')
  } catch {
    emit('state', 'error')
  }
})

const pts = computed(() => data.value?.points ?? [])
const real = computed(() => pts.value.filter((p) => !p.projected))
const latest = computed(() => real.value[real.value.length - 1] ?? pts.value[pts.value.length - 1] ?? null)
const fourWeeksAgo = computed(() => {
  const l = latest.value
  if (!l) return null
  const i = pts.value.findIndex((p) => p.date === l.date)
  return i >= 28 ? pts.value[i - 28]! : null
})
const reading = computed(() => (latest.value ? formReading(latest.value.tsb) : null))
const sentence = computed(() => {
  const l = latest.value
  if (!l || !reading.value) return ''
  const r = Math.round
  let s = `Your fitness is ${r(l.ctl)}, fatigue ${r(l.atl)} and form ${signed(l.tsb)}: ${reading.value.label}.`
  const prev = fourWeeksAgo.value
  if (prev) {
    const d = l.ctl - prev.ctl
    s += Math.abs(d) < 1.5 ? ' Fitness has held steady over the last four weeks.' : ` Fitness is ${d > 0 ? 'up' : 'down'} ${Math.abs(r(d))} over the last four weeks.`
  }
  return s
})

const { el, width } = useElementWidth()
const PAD_L = 34
const PAD_R = 58
const TOP_H = 150
const GAP = 34
const BOT_H = 96
const AXIS_H = 20
const H = TOP_H + GAP + BOT_H + AXIS_H

const chart = computed(() => {
  const p = pts.value
  if (p.length < 2) return null
  const W = width.value
  const x = (i: number) => PAD_L + (i / (p.length - 1)) * (W - PAD_L - PAD_R)
  const loadVals = p.flatMap((q) => [q.ctl, q.atl])
  const lo = Math.max(0, Math.floor((Math.min(...loadVals) - 5) / 10) * 10)
  const hi = Math.ceil((Math.max(...loadVals) + 5) / 10) * 10
  const yT = (v: number) => 6 + (1 - (v - lo) / (hi - lo)) * (TOP_H - 12)
  const tsbVals = p.map((q) => q.tsb)
  const tLo = Math.min(-35, Math.floor(Math.min(...tsbVals) / 10) * 10)
  const tHi = Math.max(15, Math.ceil(Math.max(...tsbVals) / 10) * 10)
  const top2 = TOP_H + GAP
  const yB = (v: number) => top2 + (1 - (v - tLo) / (tHi - tLo)) * BOT_H
  const last = p.length - 1
  const ticksX = p
    .map((q, i) => ({ q, i }))
    .filter(({ q, i }) => i === 0 || i === last || (new Date(`${q.date}T00:00:00Z`).getUTCDate() === 1))
    .map(({ q, i }) => ({ x: x(i), label: fmtDay(q.date), anchor: i === 0 ? 'start' : i === last ? 'end' : 'middle' }))
    .filter((t, i, arr) => i === 0 || i === arr.length - 1 || (t.x - arr[i - 1]!.x > 56 && arr[arr.length - 1]!.x - t.x > 56))
  return {
    W,
    x,
    yT,
    yB,
    ctl: pathOf(p.map((q, i) => [x(i), yT(q.ctl)])),
    atl: pathOf(p.map((q, i) => [x(i), yT(q.atl)])),
    tsb: pathOf(p.map((q, i) => [x(i), yB(q.tsb)])),
    ticksT: niceTicks(lo, hi, 3).map((v) => ({ v, y: yT(v) })),
    ticksB: [tHi > 10 ? 10 : null, 0, -10, -30].filter((v): v is number => v !== null).map((v) => ({ v, y: yB(v) })),
    band: { y: yB(-10), h: yB(-30) - yB(-10) },
    zero: yB(0),
    ticksX,
    end: { x: x(last), ctl: yT(p[last]!.ctl), atl: yT(p[last]!.atl), tsb: yB(p[last]!.tsb) },
    top2,
  }
})

// Labels at the right edge; nudge apart when fitness and fatigue end close together.
const endLabels = computed(() => {
  const c = chart.value
  if (!c) return null
  let a = c.end.ctl
  let b = c.end.atl
  if (Math.abs(a - b) < 13) {
    const mid = (a + b) / 2
    const up = a <= b
    a = mid + (up ? -7 : 7)
    b = mid + (up ? 7 : -7)
  }
  return { ctl: a, atl: b }
})

const hover = ref<number | null>(null)
function onMove(e: PointerEvent) {
  const c = chart.value
  if (!c) return
  const rect = (e.currentTarget as SVGElement).getBoundingClientRect()
  const px = e.clientX - rect.left
  const i = Math.round(((px - PAD_L) / (c.W - PAD_L - PAD_R)) * (pts.value.length - 1))
  hover.value = Math.max(0, Math.min(pts.value.length - 1, i))
}
const hp = computed(() => (hover.value === null ? null : (pts.value[hover.value] ?? null)))
const tip = computed(() => {
  const c = chart.value
  if (!c || hover.value === null) return null
  const x = c.x(hover.value)
  return { x, left: Math.min(Math.max(x - 80, 0), c.W - 160) }
})

const weekly = computed(() => pts.value.filter((_, i, arr) => (arr.length - 1 - i) % 7 === 0))
</script>

<template>
  <div v-if="data && pts.length >= 14">
    <p class="text-[15px] leading-relaxed text-ink">{{ sentence }}</p>

    <div class="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[11px] font-mono uppercase tracking-mono text-mute" aria-hidden="true">
      <span class="inline-flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" x2="18" y1="3" y2="3" stroke="var(--ink)" stroke-width="2" /></svg>Fitness (CTL)</span>
      <span class="inline-flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" x2="18" y1="3" y2="3" stroke="var(--accent)" stroke-width="2" stroke-dasharray="4 3" /></svg>Fatigue (ATL)</span>
      <span class="inline-flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" x2="18" y1="3" y2="3" stroke="var(--sport-swim)" stroke-width="2" /></svg>Form (TSB)</span>
    </div>

    <div ref="el" class="relative mt-2">
      <svg
        v-if="chart"
        :width="chart.W"
        :height="H"
        class="block touch-pan-y select-none"
        role="img"
        :aria-label="`Fitness, fatigue and form over the last 12 weeks. ${sentence}`"
        @pointermove="onMove"
        @pointerdown="onMove"
        @pointerleave="hover = null"
      >
        <!-- top panel: fitness + fatigue -->
        <g v-for="t in chart.ticksT" :key="`t${t.v}`">
          <line :x1="PAD_L" :x2="chart.W - PAD_R" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" />
          <text :x="PAD_L - 6" :y="t.y + 3.5" text-anchor="end" class="learn-axis">{{ t.v }}</text>
        </g>
        <path :d="chart.atl" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="5 3" stroke-linejoin="round" />
        <path :d="chart.ctl" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        <text v-if="endLabels" :x="chart.end.x + 6" :y="endLabels.ctl + 3.5" class="learn-label">Fitness</text>
        <text v-if="endLabels" :x="chart.end.x + 6" :y="endLabels.atl + 3.5" class="learn-label">Fatigue</text>

        <!-- bottom panel: form -->
        <rect :x="PAD_L" :y="chart.band.y" :width="chart.W - PAD_L - PAD_R" :height="chart.band.h" fill="var(--warn)" fill-opacity="0.1" />
        <text :x="chart.W - PAD_R + 6" :y="chart.band.y + chart.band.h / 2 + 3.5" class="learn-label learn-label--mute">Productive</text>
        <g v-for="t in chart.ticksB" :key="`b${t.v}`">
          <line :x1="PAD_L" :x2="chart.W - PAD_R" :y1="t.y" :y2="t.y" :stroke="t.v === 0 ? 'var(--mute-2)' : 'var(--line)'" stroke-width="1" :stroke-dasharray="t.v === 0 ? '3 3' : undefined" />
          <text :x="PAD_L - 6" :y="t.y + 3.5" text-anchor="end" class="learn-axis">{{ t.v > 0 ? `+${t.v}` : t.v }}</text>
        </g>
        <path :d="chart.tsb" fill="none" stroke="var(--sport-swim)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        <text :x="chart.end.x + 6" :y="Math.min(chart.end.tsb + 3.5, chart.band.y - 4)" class="learn-label">Form</text>

        <!-- x axis -->
        <text v-for="(t, i) in chart.ticksX" :key="`x${i}`" :x="t.x" :y="H - 4" :text-anchor="t.anchor" class="learn-axis">{{ t.label }}</text>

        <!-- hover -->
        <g v-if="hp && hover !== null" pointer-events="none">
          <line :x1="chart.x(hover)" :x2="chart.x(hover)" y1="0" :y2="H - AXIS_H" stroke="var(--ink)" stroke-opacity="0.25" stroke-width="1" />
          <circle :cx="chart.x(hover)" :cy="chart.yT(hp.ctl)" r="4" fill="var(--ink)" stroke="var(--card)" stroke-width="2" />
          <circle :cx="chart.x(hover)" :cy="chart.yT(hp.atl)" r="4" fill="var(--accent)" stroke="var(--card)" stroke-width="2" />
          <circle :cx="chart.x(hover)" :cy="chart.yB(hp.tsb)" r="4" fill="var(--sport-swim)" stroke="var(--card)" stroke-width="2" />
        </g>
      </svg>
      <div
        v-if="hp && tip"
        class="pointer-events-none absolute top-0 w-[160px] rounded-[10px] border border-line bg-surface px-3 py-2 text-[11.5px] font-mono shadow-soft tnum"
        :style="{ left: `${tip.left}px`, transform: 'translateY(-100%)' }"
      >
        <div class="text-mute">{{ fmtDay(hp.date, true) }}{{ hp.projected ? ' · projected' : '' }}</div>
        <div class="mt-0.5 flex justify-between text-ink"><span>Fitness</span><span>{{ Math.round(hp.ctl) }}</span></div>
        <div class="flex justify-between text-ink"><span>Fatigue</span><span>{{ Math.round(hp.atl) }}</span></div>
        <div class="flex justify-between text-ink"><span>Form</span><span>{{ signed(hp.tsb) }}</span></div>
      </div>
    </div>

    <details class="mt-3 text-[12px]">
      <summary class="cursor-pointer text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink">Show as table</summary>
      <table class="mt-2 w-full border-collapse font-mono tnum">
        <thead>
          <tr class="text-[11px] uppercase tracking-mono text-mute">
            <th scope="col" class="py-1 text-left font-medium">Day</th>
            <th scope="col" class="py-1 text-right font-medium">Fitness</th>
            <th scope="col" class="py-1 text-right font-medium">Fatigue</th>
            <th scope="col" class="py-1 text-right font-medium">Form</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in weekly" :key="p.date" class="border-t border-line text-ink-2">
            <th scope="row" class="py-1 text-left font-normal">{{ fmtDay(p.date, true) }}</th>
            <td class="py-1 text-right">{{ Math.round(p.ctl) }}</td>
            <td class="py-1 text-right">{{ Math.round(p.atl) }}</td>
            <td class="py-1 text-right">{{ signed(p.tsb) }}</td>
          </tr>
        </tbody>
      </table>
    </details>
  </div>
</template>

<style>
.learn-axis {
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 10px;
  fill: var(--mute-2);
}
.learn-label {
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 10.5px;
  font-weight: 600;
  fill: var(--ink-2);
}
.learn-label--mute {
  font-weight: 500;
  fill: var(--mute);
}
</style>
