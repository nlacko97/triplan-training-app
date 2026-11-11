<script setup lang="ts">
/**
 * The efficiency cloud: each steady session is a dot (x = GAP pace or
 * normalized power, y = average HR), shaded old → new in the sport's hue, with
 * one parallel fitted line per month or block. Lines moving right = faster
 * (or more watts) at the same heart rate = fitter. Regrouped per range on the
 * client with the shared pure model (shared/efficiency.ts).
 */
import type { EffCloud, EffPoint } from '~~/shared/progress'
import { bikeSourceOf, buildCloud, type BikeSource } from '~~/shared/efficiency'
import { clock, fmtDay, ramp, TIP_CLASS, tipStyle, toMs } from './format'

const props = defineProps<{ cloud: EffCloud; from: string; to: string; defaultSource?: BikeSource }>()

const sport = computed(() => props.cloud.sport)
const color = computed(() => sportColor(sport.value))
const source = ref<BikeSource>(props.defaultSource ?? 'outdoor')
const sources = computed(() => {
  if (sport.value !== 'bike') return []
  const pts = props.cloud.points.filter((p) => p.date >= props.from && p.date <= props.to)
  return (['outdoor', 'indoor'] as const).filter((s) => pts.some((p) => bikeSourceOf(p) === s))
})
watch(sources, (s) => {
  if (s.length === 1) source.value = s[0]!
}, { immediate: true })

const model = computed(() => {
  const pts = props.cloud.points.filter((p) => sport.value !== 'bike' || bikeSourceOf(p) === source.value)
  return buildCloud(sport.value, pts, props.cloud.band, { from: props.from, to: props.to })
})

const fmtX = (x: number) => (sport.value === 'run' ? `${clock(x)}/km` : `${Math.round(x)} W`)

const root = ref<HTMLElement | null>(null)
const W = useChartWidth(root, 640)
const H = 300
const PAD_L = 34
const PAD_R = 92
const TOP = 20
const BOTTOM = H - 26

const chart = computed(() => {
  const m = model.value
  if (!m) return null
  const pts = m.points
  const xs = pts.map((p) => p.x)
  const hrs = pts.map((p) => p.hr)
  const xLo = Math.min(...xs)
  const xHi = Math.max(...xs)
  const xPad = Math.max(sport.value === 'run' ? 8 : 6, (xHi - xLo) * 0.06)
  const hrLo = Math.floor(Math.min(...hrs, m.band.lo) - 2)
  const hrHi = Math.ceil(Math.max(...hrs, m.band.hi) + 2)
  const run = sport.value === 'run'
  // Faster / stronger is always to the right.
  const xOf = (x: number) => {
    const f = (x - (xLo - xPad)) / (xHi + xPad - (xLo - xPad))
    return PAD_L + (run ? 1 - f : f) * (W.value - PAD_L - PAD_R)
  }
  const yOf = (hr: number) => BOTTOM - ((hr - hrLo) / (hrHi - hrLo)) * (BOTTOM - TOP)
  const t0 = toMs(props.from)
  const t1 = toMs(props.to)
  const dots = pts.map((p) => ({ p, cx: xOf(p.x), cy: yOf(p.hr), op: ramp((toMs(p.date) - t0) / Math.max(1, t1 - t0)) }))
  const n = m.groups.length
  const lines = m.groups.map((g, i) => {
    const y = (x: number) => g.hrAtRef + m.slope * (x - m.refX)
    return {
      g,
      x1: xOf(g.xMin),
      y1: yOf(y(g.xMin)),
      x2: xOf(g.xMax),
      y2: yOf(y(g.xMax)),
      op: ramp(n > 1 ? i / (n - 1) : 1, 0.3),
      last: i === n - 1,
      first: i === 0,
      atRef: xOf(g.xAtRefHr),
    }
  })
  const span = xHi - xLo + 2 * xPad
  const stepX = run ? (span > 120 ? 30 : span > 60 ? 15 : 10) : span > 120 ? 40 : span > 60 ? 20 : 10
  const xTicks: Array<{ x: number; label: string }> = []
  for (let v = Math.ceil((xLo - xPad) / stepX) * stepX; v <= xHi + xPad; v += stepX) xTicks.push({ x: xOf(v), label: run ? clock(v) : `${v}` })
  const hrTicks: Array<{ y: number; v: number }> = []
  for (let v = Math.ceil(hrLo / 10) * 10; v <= hrHi; v += 10) hrTicks.push({ y: yOf(v), v })
  const firstLine = lines[0]
  const lastLine = lines[lines.length - 1]
  const arrow = n >= 2 && firstLine && lastLine && Math.abs(lastLine.atRef - firstLine.atRef) > 4 ? { x1: firstLine.atRef, x2: lastLine.atRef, y: yOf(m.refHr) } : null
  return { dots, lines, xTicks, hrTicks, refY: yOf(m.refHr), arrow, run }
})

const hover = ref<{ p: EffPoint; x: number; y: number } | null>(null)
const showHow = ref(false)
const n = computed(() => model.value?.points.filter((p) => p.used).length ?? 0)
const hollow = computed(() => model.value?.points.filter((p) => !p.used).length ?? 0)
</script>

<template>
  <div ref="root">
    <div class="flex items-start justify-between gap-3 flex-wrap mb-2">
      <div class="min-w-0">
        <div class="flex items-center gap-2">
          <span class="w-2 h-2 rounded-full" :style="{ background: color }" />
          <h3 class="text-[14px] font-semibold">{{ sport === 'run' ? 'Pace at the same heart rate' : 'Power at the same heart rate' }}</h3>
        </div>
        <p class="text-[11px] font-mono text-mute mt-0.5">
          {{ sport === 'run' ? 'Steady runs: grade-adjusted pace vs average HR' : 'Steady rides: normalized power vs average HR' }} · {{ n }} sessions
        </p>
      </div>
      <div v-if="sources.length > 1" class="card-tight inline-flex p-0.5" role="group" aria-label="Indoor or outdoor rides">
        <button
          v-for="s in sources"
          :key="s"
          type="button"
          class="px-2.5 py-1 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
          :class="source === s ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          :aria-pressed="source === s"
          @click="source = s"
        >
          {{ s }}
        </button>
      </div>
    </div>

    <p v-if="model?.sentence" class="text-[14px] leading-snug text-ink-2 mb-3 max-w-[62ch]">{{ model.sentence }}</p>
    <p v-else-if="model" class="text-[13px] text-mute mb-3">Not enough steady sessions in this window to compare blocks yet.</p>

    <div v-if="chart && model" class="relative">
      <svg :viewBox="`0 0 ${W} ${H}`" class="w-full h-auto" role="img" :aria-label="model.sentence ?? 'Efficiency cloud'" @mouseleave="hover = null">
        <line v-for="t in chart.hrTicks" :key="`h${t.v}`" :x1="PAD_L" :x2="W - PAD_R" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" opacity="0.55" />
        <text v-for="t in chart.hrTicks" :key="`hl${t.v}`" :x="PAD_L - 6" :y="t.y + 3" text-anchor="end" fill="var(--mute-2)" class="ec-tick">{{ t.v }}</text>
        <text :x="PAD_L - 6" :y="9" text-anchor="end" fill="var(--mute-2)" class="ec-tick">bpm</text>
        <line :x1="PAD_L" :x2="W - PAD_R" :y1="BOTTOM" :y2="BOTTOM" stroke="var(--line)" stroke-width="1" />
        <text v-for="t in chart.xTicks" :key="`x${t.label}`" :x="t.x" :y="BOTTOM + 12" text-anchor="middle" fill="var(--mute-2)" class="ec-tick">{{ t.label }}</text>
        <text :x="W - PAD_R" :y="H - 2" text-anchor="end" fill="var(--mute)" class="ec-tick">{{ chart.run ? 'faster pace →' : 'more watts →' }}</text>

        <!-- reference HR -->
        <line :x1="PAD_L" :x2="W - PAD_R" :y1="chart.refY" :y2="chart.refY" stroke="var(--ink)" stroke-width="1" opacity="0.3" />
        <text :x="W - PAD_R + 6" :y="chart.refY + 3" fill="var(--ink)" class="ec-tick">{{ model.refHr }} bpm</text>

        <!-- dots: old → new is light → dark -->
        <circle
          v-for="d in chart.dots"
          :key="d.p.externalId"
          :cx="d.cx"
          :cy="d.cy"
          r="4"
          :fill="d.p.used ? color : 'var(--surface)'"
          :fill-opacity="d.p.used ? d.op : 1"
          :stroke="d.p.used ? 'var(--surface)' : color"
          :stroke-width="d.p.used ? 1.5 : 1.25"
          :stroke-opacity="d.p.used ? 1 : 0.7"
          class="cursor-pointer"
          @mouseenter="hover = { p: d.p, x: d.cx, y: d.cy }"
          @click="navigateTo(`/activities/${d.p.externalId}`)"
        />

        <!-- one parallel line per group -->
        <g v-for="l in chart.lines" :key="l.g.key">
          <line :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" stroke="var(--surface)" :stroke-width="l.last ? 5 : 4" stroke-linecap="round" />
          <line :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" :stroke="color" :stroke-opacity="l.op" :stroke-width="l.last ? 2.5 : 1.75" stroke-linecap="round" />
          <circle :cx="l.atRef" :cy="chart.refY" :r="l.last || l.first ? 3.5 : 2.5" :fill="color" :fill-opacity="l.op" stroke="var(--surface)" stroke-width="1.5" />
        </g>
        <!-- then → now along the reference HR -->
        <g v-if="chart.arrow">
          <line :x1="chart.arrow.x1" :x2="chart.arrow.x2" :y1="chart.arrow.y - 9" :y2="chart.arrow.y - 9" stroke="var(--ink)" stroke-width="1.25" />
          <path :d="`M${chart.arrow.x2},${chart.arrow.y - 9} l${chart.arrow.x2 > chart.arrow.x1 ? -5 : 5},-3 v6 Z`" fill="var(--ink)" />
        </g>

        <g v-if="hover" pointer-events="none">
          <circle :cx="hover.x" :cy="hover.y" r="6.5" fill="none" stroke="var(--ink)" stroke-width="1.25" />
        </g>
      </svg>

      <div
        v-if="hover"
        :class="TIP_CLASS"
        :style="tipStyle((hover.x / W) * 100, `${Math.max(0, (hover.y / H) * 100 - 30)}%`)"
      >
        <div class="text-mute uppercase tracking-mono">{{ fmtDay(hover.p.date) }}</div>
        <div class="text-ink truncate max-w-[200px]">{{ hover.p.title }}</div>
        <div class="text-ink-2 tnum mt-0.5">{{ fmtX(hover.p.x) }} · {{ hover.p.hr }} bpm · {{ hover.p.durationMin }} min</div>
        <div v-if="hover.p.flag" class="text-warn mt-0.5">Not counted: {{ hover.p.flag }}</div>
      </div>

      <!-- legend: groups, old → new -->
      <ul class="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-[10.5px] font-mono text-mute">
        <li v-for="l in chart.lines" :key="l.g.key" class="flex items-center gap-1.5">
          <span class="w-4 h-[2.5px] rounded" :style="{ background: color, opacity: l.op }" />
          {{ l.g.label }} <span class="text-mute-2">· {{ fmtX(l.g.xAtRefHr) }} · n {{ l.g.n }}</span>
        </li>
        <li v-if="hollow" class="flex items-center gap-1.5">
          <span class="w-2.5 h-2.5 rounded-full border" :style="{ borderColor: color }" /> not counted ({{ hollow }})
        </li>
      </ul>
    </div>
    <div v-else class="h-40 flex items-center justify-center text-[11px] font-mono uppercase tracking-mono text-mute-2 border border-dashed border-line rounded-card-tight">
      No steady {{ sport === 'run' ? 'runs' : 'rides' }} with heart rate in this window
    </div>

    <button type="button" class="mt-2 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink" :aria-expanded="showHow" @click="showHow = !showHow">
      {{ showHow ? '−' : '+' }} How sessions are picked
    </button>
    <div v-if="showHow" class="mt-1.5 text-[12px] text-mute leading-relaxed space-y-1">
      <p>Heart-rate band {{ cloud.band.lo }}–{{ cloud.band.hi }} bpm (easy to steady aerobic work).</p>
      <ul class="list-disc pl-4 space-y-0.5">
        <li v-for="f in cloud.filters" :key="f">{{ f }}</li>
      </ul>
      <p v-if="model">
        Each line is fitted with the same slope ({{ sport === 'run' ? `${Math.abs(model.slope * 10).toFixed(1)} bpm per 10 s/km` : `${(model.slope * 10).toFixed(1)} bpm per 10 W` }}{{ model.slopeSource === 'default' ? ', a typical value: too little spread to fit yours' : ', fitted on your sessions' }}), so a sideways shift is a real change at the same heart rate. Months or blocks need at least 4 sessions to get a line.
      </p>
    </div>
  </div>
</template>

<style scoped>
.ec-tick {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
</style>
