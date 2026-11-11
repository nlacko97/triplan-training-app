<script setup lang="ts">
/**
 * "In your data" for a wellness metric over the owner's last 60 days: daily
 * readings as dots, the 7-day average as a line and, for HRV and resting HR,
 * the normal band TriPlan's readiness model uses (60-day baseline before the
 * week, ± 0.75 SD; shared/readiness.ts). Sleep shows hours against 7 h.
 */
import type { ApiLearnWellness, LearnWellnessMetric } from '~~/shared/learn/yourData'
import { fmtDay, niceTicks, pathOf, useElementWidth } from './chart'

const props = withDefaults(defineProps<{ metric?: LearnWellnessMetric }>(), { metric: 'hrv' })
const emit = defineEmits<{ state: ['loading' | 'ready' | 'empty' | 'error'] }>()
const data = ref<ApiLearnWellness | null>(null)

const META = {
  hrv: { name: 'HRV', unit: 'ms', reading: 'Morning reading', dec: 0 },
  'resting-hr': { name: 'resting heart rate', unit: 'bpm', reading: 'Morning reading', dec: 0 },
  sleep: { name: 'sleep', unit: 'h', reading: 'Night', dec: 1 },
  vo2max: { name: 'VO₂max estimate', unit: 'ml/kg/min', reading: 'Daily estimate', dec: 0 },
} as const
const meta = computed(() => META[props.metric])

onMounted(async () => {
  emit('state', 'loading')
  try {
    data.value = await $fetch<ApiLearnWellness>('/api/learn/data/wellness', { query: { metric: props.metric } })
    emit('state', data.value.days.length && data.value.latest ? 'ready' : 'empty')
  } catch {
    emit('state', 'error')
  }
})

const days = computed(() => data.value?.days ?? [])
const L = computed(() => data.value?.latest ?? null)
const fmt = (v: number | null | undefined) => (v === null || v === undefined ? '—' : v.toFixed(meta.value.dec))
const u = computed(() => (props.metric === 'sleep' ? ' h' : ` ${meta.value.unit}`))
const noBand = computed(() => props.metric === 'sleep' || props.metric === 'vo2max')

const sentence = computed(() => {
  const l = L.value
  if (!l || l.mean7 === null) return ''
  if (props.metric === 'vo2max') {
    const first = days.value.find((d) => d.value !== null)
    const change = first && l.value !== null ? l.value - first.value! : null
    return `Your watch's latest VO₂max estimate is ${fmt(l.value)} ml/kg/min${change !== null && Math.abs(change) >= 1 ? `, ${change > 0 ? 'up' : 'down'} ${Math.abs(Math.round(change))} over the last two months` : ', flat over the last two months'}. Read the trend, not the absolute number.`
  }
  if (props.metric === 'sleep') {
    let s = `You averaged ${fmt(l.mean7)} hours a night over the last week`
    s += l.shortNights ? `, with ${l.shortNights} ${l.shortNights === 1 ? 'night' : 'nights'} under 7 hours.` : ', and no night under 7 hours.'
    if (l.score !== null) s += ` Your watch scored last night ${Math.round(l.score)}.`
    return s
  }
  if (l.low === null || l.high === null) {
    return `Your 7-day average is ${fmt(l.mean7)}${u.value}. TriPlan needs at least 7 readings from before this week to set your normal range; it has ${l.baselinePoints} so far.`
  }
  const where = l.status === 'below' ? 'below' : l.status === 'above' ? 'above' : 'inside'
  let s = `Your 7-day average is ${fmt(l.mean7)}${u.value}, ${where} your normal range of ${fmt(l.low)}–${fmt(l.high)}${u.value}.`
  if (l.value !== null) {
    const when = l.daysStale === 0 ? 'This morning' : l.daysStale === 1 ? 'Yesterday' : `Your last reading (${l.daysStale} days ago)`
    const out = l.value < l.low || l.value > l.high
    s += ` ${when}: ${fmt(l.value)}${u.value}${out ? ', outside the range on its own, which matters less than the average' : ', inside the range'}.`
  }
  const bad = props.metric === 'resting-hr' ? l.status === 'above' : l.status === 'below'
  if (bad) s += ' Several days out here is the signal worth acting on.'
  return s
})

const { el, width } = useElementWidth()
const PAD_L = 34
const PAD_R = 62
const PLOT_H = 170
const AXIS_H = 20
const H = PLOT_H + AXIS_H

const chart = computed(() => {
  const d = days.value
  if (d.length < 2) return null
  const W = width.value
  const x = (i: number) => PAD_L + (i / (d.length - 1)) * (W - PAD_L - PAD_R)
  const vals = d.flatMap((q) => [q.value, q.mean7, q.low, q.high]).filter((v): v is number => v !== null)
  if (props.metric === 'sleep') vals.push(7)
  const step = props.metric === 'sleep' ? 1 : props.metric === 'vo2max' ? 2 : 5
  const lo = Math.floor((Math.min(...vals) - step / 2) / step) * step
  const hi = Math.ceil((Math.max(...vals) + step / 2) / step) * step
  const y = (v: number) => 6 + (1 - (v - lo) / (hi - lo)) * (PLOT_H - 12)
  const upper: string[] = []
  const lower: string[] = []
  d.forEach((q, i) => {
    if (q.low === null || q.high === null) return
    upper.push(`${x(i).toFixed(1)} ${y(q.high).toFixed(1)}`)
    lower.unshift(`${x(i).toFixed(1)} ${y(q.low).toFixed(1)}`)
  })
  const last = d.length - 1
  const lastBand = [...d].reverse().find((q) => q.low !== null && q.high !== null)
  const lastMean = [...d].reverse().find((q) => q.mean7 !== null)
  return {
    W,
    x,
    y,
    band: upper.length > 1 ? `M${upper.join('L')}L${lower.join('L')}Z` : null,
    mean: pathOf(d.map((q, i) => (q.mean7 === null ? null : [x(i), y(q.mean7)]))),
    dots: d
      .map((q, i) => (q.value === null ? null : { cx: x(i), cy: y(q.value), out: q.low !== null && q.high !== null && (q.value < q.low || q.value > q.high) }))
      .filter(Boolean) as Array<{ cx: number; cy: number; out: boolean }>,
    ticks: niceTicks(lo, hi, 4).map((v) => ({ v, y: y(v) })),
    xTicks: [0, Math.round(last / 2), last].map((i, k) => ({ x: x(i), label: fmtDay(d[i]!.date), anchor: k === 0 ? 'start' : k === 2 ? 'end' : 'middle' })),
    endX: x(last),
    bandLabelY: lastBand ? y((lastBand.low! + lastBand.high!) / 2) : null,
    meanY: lastMean ? y(lastMean.mean7!) : null,
    sevenY: props.metric === 'sleep' ? y(7) : null,
  }
})

const hover = ref<number | null>(null)
function onMove(e: PointerEvent) {
  const c = chart.value
  if (!c) return
  const rect = (e.currentTarget as SVGElement).getBoundingClientRect()
  const i = Math.round(((e.clientX - rect.left - PAD_L) / (c.W - PAD_L - PAD_R)) * (days.value.length - 1))
  hover.value = Math.max(0, Math.min(days.value.length - 1, i))
}
const hp = computed(() => (hover.value === null ? null : (days.value[hover.value] ?? null)))
const tipLeft = computed(() => (chart.value && hover.value !== null ? Math.min(Math.max(chart.value.x(hover.value) - 85, 0), chart.value.W - 170) : 0))
const weekly = computed(() => days.value.filter((_, i, arr) => (arr.length - 1 - i) % 7 === 0))
const hasBand = computed(() => !noBand.value)
</script>

<template>
  <div v-if="data && L && days.length">
    <p class="text-[15px] leading-relaxed text-ink">{{ sentence }}</p>

    <div class="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[11px] font-mono uppercase tracking-mono text-mute" aria-hidden="true">
      <span class="inline-flex items-center gap-1.5"><svg width="10" height="10"><circle cx="5" cy="5" r="3.5" fill="var(--mute-2)" /></svg>{{ meta.reading }}</span>
      <span class="inline-flex items-center gap-1.5"><svg width="18" height="6"><line x1="0" x2="18" y1="3" y2="3" stroke="var(--ink)" stroke-width="2" /></svg>7-day average</span>
      <span v-if="hasBand" class="inline-flex items-center gap-1.5"><svg width="14" height="10"><rect width="14" height="10" rx="2" fill="var(--positive)" fill-opacity="0.18" /></svg>Your normal range</span>
    </div>

    <div ref="el" class="relative mt-2">
      <svg
        v-if="chart"
        :width="chart.W"
        :height="H"
        class="block touch-pan-y select-none"
        role="img"
        :aria-label="`${meta.name} over the last 60 days. ${sentence}`"
        @pointermove="onMove"
        @pointerdown="onMove"
        @pointerleave="hover = null"
      >
        <g v-for="t in chart.ticks" :key="t.v">
          <line :x1="PAD_L" :x2="chart.W - PAD_R" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" />
          <text :x="PAD_L - 6" :y="t.y + 3.5" text-anchor="end" class="learn-axis">{{ t.v }}</text>
        </g>
        <path v-if="chart.band" :d="chart.band" fill="var(--positive)" fill-opacity="0.16" />
        <g v-if="chart.sevenY !== null">
          <line :x1="PAD_L" :x2="chart.W - PAD_R" :y1="chart.sevenY" :y2="chart.sevenY" stroke="var(--warn)" stroke-width="1" stroke-dasharray="4 3" />
          <text :x="chart.endX + 6" :y="chart.sevenY + 14" class="learn-label learn-label--mute">7 h</text>
        </g>
        <circle v-for="(d, i) in chart.dots" :key="i" :cx="d.cx" :cy="d.cy" r="3.5" :fill="d.out ? 'var(--mute)' : 'var(--mute-2)'" :fill-opacity="d.out ? 0.9 : 0.55" stroke="var(--card)" stroke-width="1" />
        <path :d="chart.mean" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        <text v-if="chart.meanY !== null" :x="chart.endX + 6" :y="chart.meanY + 3.5" class="learn-label">7-day</text>
        <text v-if="chart.bandLabelY !== null && chart.meanY !== null && Math.abs(chart.bandLabelY - chart.meanY) > 12" :x="chart.endX + 6" :y="chart.bandLabelY + 3.5" class="learn-label learn-label--mute">Normal</text>
        <text :x="PAD_L" y="10" class="learn-axis">{{ meta.unit }}</text>
        <text v-for="(t, i) in chart.xTicks" :key="`x${i}`" :x="t.x" :y="H - 4" :text-anchor="t.anchor" class="learn-axis">{{ t.label }}</text>
        <g v-if="hp && hover !== null" pointer-events="none">
          <line :x1="chart.x(hover)" :x2="chart.x(hover)" y1="0" :y2="PLOT_H" stroke="var(--ink)" stroke-opacity="0.25" stroke-width="1" />
          <circle v-if="hp.mean7 !== null" :cx="chart.x(hover)" :cy="chart.y(hp.mean7)" r="4" fill="var(--ink)" stroke="var(--card)" stroke-width="2" />
          <circle v-if="hp.value !== null" :cx="chart.x(hover)" :cy="chart.y(hp.value)" r="4.5" fill="var(--mute)" stroke="var(--card)" stroke-width="2" />
        </g>
      </svg>
      <div
        v-if="hp"
        class="pointer-events-none absolute top-0 w-[170px] rounded-[10px] border border-line bg-surface px-3 py-2 text-[11.5px] font-mono shadow-soft tnum"
        :style="{ left: `${tipLeft}px`, transform: 'translateY(-100%)' }"
      >
        <div class="text-mute">{{ fmtDay(hp.date, true) }}</div>
        <div class="mt-0.5 flex justify-between text-ink"><span>{{ meta.reading }}</span><span>{{ fmt(hp.value) }}{{ u }}</span></div>
        <div class="flex justify-between text-ink"><span>7-day</span><span>{{ fmt(hp.mean7) }}{{ u }}</span></div>
        <div v-if="hasBand" class="flex justify-between text-ink"><span>Normal</span><span>{{ hp.low === null ? '—' : `${fmt(hp.low)}–${fmt(hp.high)}` }}</span></div>
        <div v-else-if="hp.score !== null" class="flex justify-between text-ink"><span>Score</span><span>{{ Math.round(hp.score) }}</span></div>
      </div>
    </div>

    <details class="mt-3 text-[12px]">
      <summary class="cursor-pointer text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink">Show as table</summary>
      <table class="mt-2 w-full border-collapse font-mono tnum">
        <thead>
          <tr class="text-[11px] uppercase tracking-mono text-mute">
            <th scope="col" class="py-1 text-left font-medium">Day</th>
            <th scope="col" class="py-1 text-right font-medium">{{ meta.reading }}</th>
            <th scope="col" class="py-1 text-right font-medium">7-day</th>
            <th v-if="hasBand" scope="col" class="py-1 text-right font-medium">Normal</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="d in weekly" :key="d.date" class="border-t border-line text-ink-2">
            <th scope="row" class="py-1 text-left font-normal">{{ fmtDay(d.date, true) }}</th>
            <td class="py-1 text-right">{{ fmt(d.value) }}</td>
            <td class="py-1 text-right">{{ fmt(d.mean7) }}</td>
            <td v-if="hasBand" class="py-1 text-right">{{ d.low === null ? '—' : `${fmt(d.low)}–${fmt(d.high)}` }}</td>
          </tr>
        </tbody>
      </table>
    </details>
  </div>
</template>
