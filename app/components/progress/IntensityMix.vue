<script setup lang="ts">
/**
 * Weekly intensity mix: 100 %-stacked bars of time below LT1 / between / above
 * LT2 (rides by power, runs by HR; server/services/progress/intensity.ts),
 * with the plan phase's intended mix drawn as two short target ticks.
 * Zones are ordered, so they share one hue (ink) light → dark.
 */
import type { IntensityResponse } from '~~/shared/progress'
import { fmtDay, TIP_CLASS, tipStyle } from './format'
import { PHASE_LABELS, type PlanPhase } from '~~/shared/schemas/plan'

const props = defineProps<{ data: IntensityResponse; from: string }>()

const root = ref<HTMLElement | null>(null)
const W = useChartWidth(root, 640)
const H = 170
const PAD_L = 30
const PAD_R = 8
const TOP = 8
const BOTTOM = H - 20
const ZONES = [
  { key: 'low', label: 'Below LT1 (easy)', op: 0.18 },
  { key: 'mid', label: 'Between LT1 and LT2', op: 0.5 },
  { key: 'high', label: 'Above LT2 (hard)', op: 0.92 },
] as const

const weeks = computed(() => props.data.weeks.filter((w) => w.weekStart >= props.from.slice(0, 10) || props.data.weeks.length <= 12))
const chart = computed(() => {
  const ws = weeks.value
  if (!ws.length) return null
  const slot = (W.value - PAD_L - PAD_R) / ws.length
  const bw = Math.min(24, Math.max(4, slot * 0.68))
  const yOf = (f: number) => BOTTOM - f * (BOTTOM - TOP)
  const bars = ws.map((w, i) => {
    const total = w.low + w.mid + w.high
    const x = PAD_L + slot * (i + 0.5) - bw / 2
    let acc = 0
    const segs = total > 0
      ? ZONES.map((z) => {
          const v = w[z.key] / total
          const y0 = yOf(acc)
          acc += v
          const y1 = yOf(acc)
          return { key: z.key, op: z.op, y: y1, h: Math.max(0, y0 - y1 - (z.key === 'low' ? 0 : 1.5)) }
        }).filter((s) => s.h > 0.3)
      : []
    const t = w.target
    const ticks = t ? [yOf(t.low), yOf(t.low + t.mid)] : []
    return { w, i, x, bw, segs, total, ticks, cx: x + bw / 2 }
  })
  const step = Math.max(1, Math.ceil(ws.length / 6))
  const labels = bars.filter((b) => b.i % step === 0).map((b) => ({ x: b.cx, label: fmtDay(b.w.weekStart, false) }))
  return { bars, labels, yOf, slot }
})

const hoverI = ref<number | null>(null)
function onMove(evt: MouseEvent) {
  const c = chart.value
  if (!c) return
  const r = (evt.currentTarget as SVGElement).getBoundingClientRect()
  const x = ((evt.clientX - r.left) / r.width) * W.value
  hoverI.value = Math.max(0, Math.min(c.bars.length - 1, Math.floor((x - PAD_L) / c.slot)))
}
const hover = computed(() => (hoverI.value !== null ? chart.value?.bars[hoverI.value] ?? null : null))
const pct = (v: number, t: number) => (t > 0 ? `${Math.round((v / t) * 100)}%` : '—')
const hm = (min: number) => `${Math.floor(min / 60)}h${String(Math.round(min % 60)).padStart(2, '0')}`

/** Share of easy time over the last 4 complete weeks, for the one-line read. */
const read = computed(() => {
  const ws = weeks.value.slice(0, -1).slice(-4)
  const tot = ws.reduce((a, w) => ({ low: a.low + w.low, mid: a.mid + w.mid, high: a.high + w.high }), { low: 0, mid: 0, high: 0 })
  const t = tot.low + tot.mid + tot.high
  if (t < 60) return null
  const target = [...ws].reverse().find((w) => w.target)?.target ?? null
  const low = Math.round((tot.low / t) * 100)
  const mid = Math.round((tot.mid / t) * 100)
  const high = Math.round((tot.high / t) * 100)
  let s = `Last 4 weeks: ${low}% easy, ${mid}% between the thresholds, ${high}% hard.`
  if (target) {
    const tl = Math.round(target.low * 100)
    if (low < tl - 7) s += ` The plan asks for about ${tl}% easy: more of your time sits in the middle than intended.`
    else s += ` Close to the plan's ~${tl}% easy.`
  }
  return s
})
</script>

<template>
  <div ref="root">
    <p v-if="read" class="text-[13.5px] text-ink-2 leading-snug mb-3 max-w-[62ch]">{{ read }}</p>
    <div v-if="chart" class="relative">
      <svg :viewBox="`0 0 ${W} ${H}`" class="w-full h-auto" role="img" aria-label="Weekly intensity mix" @mousemove="onMove" @mouseleave="hoverI = null">
        <line v-for="f in [0, 0.5, 1]" :key="f" :x1="PAD_L" :x2="W - PAD_R" :y1="chart.yOf(f)" :y2="chart.yOf(f)" stroke="var(--line)" stroke-width="1" :opacity="f === 0 ? 1 : 0.5" />
        <text v-for="f in [0, 0.5, 1]" :key="`t${f}`" :x="PAD_L - 5" :y="chart.yOf(f) + 3" text-anchor="end" fill="var(--mute-2)" class="im-tick">{{ f * 100 }}%</text>
        <g v-for="b in chart.bars" :key="b.w.weekStart" :opacity="hover && hover.i !== b.i ? 0.55 : 1">
          <rect v-for="s in b.segs" :key="s.key" :x="b.x" :y="s.y" :width="b.bw" :height="s.h" fill="var(--ink)" :fill-opacity="s.op" :rx="s.key === 'high' ? 2 : 0" />
          <rect v-if="!b.segs.length" :x="b.x" :y="chart.yOf(1)" :width="b.bw" :height="chart.yOf(0) - chart.yOf(1)" fill="none" stroke="var(--line)" stroke-width="1" />
          <line v-for="(ty, k) in b.ticks" :key="k" :x1="b.x - 2" :x2="b.x + b.bw + 2" :y1="ty" :y2="ty" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" />
        </g>
        <text v-for="l in chart.labels" :key="l.label" :x="l.x" :y="H - 5" text-anchor="middle" fill="var(--mute-2)" class="im-tick">{{ l.label }}</text>
      </svg>
      <div v-if="hover" :class="TIP_CLASS" :style="tipStyle((hover.cx / W) * 100, '0px')">
        <div class="text-mute uppercase tracking-mono mb-1">Week of {{ fmtDay(hover.w.weekStart) }}<span v-if="hover.w.phase"> · {{ PHASE_LABELS[hover.w.phase as PlanPhase] ?? hover.w.phase }}</span></div>
        <div v-for="z in ZONES" :key="z.key" class="flex justify-between gap-3">
          <span class="text-mute">{{ z.label }}</span>
          <span class="text-ink tnum">{{ pct(hover.w[z.key], hover.total) }} · {{ hm(hover.w[z.key]) }}</span>
        </div>
        <div v-if="hover.w.target" class="text-mute-2 mt-1">Plan: {{ Math.round(hover.w.target.low * 100) }} / {{ Math.round(hover.w.target.mid * 100) }} / {{ Math.round(hover.w.target.high * 100) }}%</div>
        <div v-if="hover.w.unzoned" class="text-mute-2">{{ hm(hover.w.unzoned) }} without zone data</div>
      </div>
    </div>
    <ul class="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-[10.5px] font-mono text-mute">
      <li v-for="z in ZONES" :key="z.key" class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-sm bg-ink" :style="{ opacity: z.op }" />{{ z.label }}</li>
      <li class="flex items-center gap-1.5"><span class="w-3 h-[2px] rounded bg-accent" />Plan's intended mix</li>
    </ul>
    <p class="text-[10.5px] font-mono text-mute-2 mt-1.5">{{ data.note }}</p>
  </div>
</template>

<style scoped>
.im-tick {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
</style>
