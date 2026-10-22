<script setup lang="ts">
/**
 * Training-volume chart (Strava-style). Self-contained: owns its metric / sport
 * / range / compare controls and fetches /api/stats/volume on change. Current
 * period renders as a filled area + line; the comparison period (if any) sits
 * behind in a lighter shade of the same colour so you can read this block
 * against a previous one at a glance.
 */
import { formatDistance, formatDuration } from '~/composables/useFormat'

type Bucket = { start: string; current: number; compare: number | null }
type VolumeResponse = {
  metric: 'distance' | 'time'
  sport: 'all' | 'swim' | 'bike' | 'run'
  range: 'week' | 'month' | '3m' | '6m' | 'ytd' | 'year'
  compare: 'none' | 'prev' | 'year1' | 'year2'
  granularity: 'daily' | 'weekly'
  unit: 'km' | 'h'
  from: string
  to: string
  compareFrom: string | null
  compareTo: string | null
  buckets: Bucket[]
  totals: { current: number; compare: number | null; deltaPct: number | null }
  compareLabel: string | null
}

const api = useApi()

const metric = ref<'distance' | 'time'>('distance')
const sport = ref<'all' | 'swim' | 'bike' | 'run'>('all')
const range = ref<VolumeResponse['range']>('3m')
const compare = ref<VolumeResponse['compare']>('none')

const data = ref<VolumeResponse | null>(null)
const loading = ref(false)

const METRICS = [
  { key: 'distance', label: 'Distance' },
  { key: 'time', label: 'Time' },
] as const
const SPORTS = [
  { key: 'all', label: 'All' },
  { key: 'swim', label: 'Swim' },
  { key: 'bike', label: 'Bike' },
  { key: 'run', label: 'Run' },
] as const
const RANGES = [
  { key: 'week', label: '1W' },
  { key: 'month', label: '1M' },
  { key: '3m', label: '3M' },
  { key: '6m', label: '6M' },
  { key: 'ytd', label: 'YTD' },
  { key: 'year', label: '1Y' },
] as const
const COMPARES = [
  { key: 'none', label: 'Off' },
  { key: 'prev', label: 'Prev' },
  { key: 'year1', label: '1Y ago' },
  { key: 'year2', label: '2Y ago' },
] as const

// Sport colours come from the shared theme-aware palette (app/utils/sport.ts);
// "All" draws in ink.
const lineColor = computed(() => (sport.value === 'all' ? 'var(--ink)' : sportColor(sport.value)))

async function load() {
  loading.value = true
  try {
    data.value = await api<VolumeResponse>('/api/stats/volume', {
      query: { metric: metric.value, sport: sport.value, range: range.value, compare: compare.value },
    })
  } finally {
    loading.value = false
  }
}
await load()
watch([metric, sport, range, compare], () => load())

function fmtValue(v: number): string {
  if (!data.value) return String(v)
  return data.value.metric === 'distance' ? formatDistance(v * 1000) : formatDuration(v * 3600)
}

const totalDisplay = computed(() => (data.value ? fmtValue(data.value.totals.current) : '—'))
const compareDisplay = computed(() =>
  data.value?.totals.compare != null ? fmtValue(data.value.totals.compare) : null,
)

function fmtDay(iso: string | null) {
  if (!iso) return ''
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
}
const currentRange = computed(() =>
  data.value ? `${fmtDay(data.value.from)} – ${fmtDay(data.value.to)}` : '',
)
const compareRange = computed(() =>
  data.value?.compareFrom ? `${fmtDay(data.value.compareFrom)} – ${fmtDay(data.value.compareTo)}` : '',
)

const W = 600
const H = 176
const PAD_L = 8
const PAD_R = 38 // values live on the right
const PAD_T = 12
const PAD_B = 24

/** Catmull-Rom → cubic-bézier smoothing for the lines. */
function smoothPath(coords: { x: number; y: number }[]) {
  if (coords.length === 0) return ''
  if (coords.length === 1) return `M${coords[0]!.x},${coords[0]!.y}`
  let d = `M${coords[0]!.x},${coords[0]!.y}`
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i === 0 ? 0 : i - 1]!
    const p1 = coords[i]!
    const p2 = coords[i + 1]!
    const p3 = coords[i + 2 < coords.length ? i + 2 : i + 1]!
    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6
    d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`
  }
  return d
}

const chart = computed(() => {
  const d = data.value
  if (!d || d.buckets.length === 0) return null
  const n = d.buckets.length
  const innerW = W - PAD_L - PAD_R
  const innerH = H - PAD_T - PAD_B
  const baseY = PAD_T + innerH

  const hasCompare = d.compare !== 'none'
  const vals = d.buckets.flatMap((b) => [b.current, hasCompare ? (b.compare ?? 0) : 0])
  const maxV = Math.max(1, ...vals) * 1.14
  const yOf = (v: number) => PAD_T + innerH - (v / maxV) * innerH
  const xOf = (i: number) => PAD_L + (n === 1 ? innerW / 2 : (innerW * i) / (n - 1))

  const pts = (pick: (b: Bucket) => number) => d.buckets.map((b, i) => ({ x: xOf(i), y: yOf(pick(b)) }))

  const curPts = pts((b) => b.current)
  const curLine = smoothPath(curPts)
  const curArea = `${curLine} L${curPts[curPts.length - 1]!.x},${baseY} L${curPts[0]!.x},${baseY} Z`

  const cmpPtsRaw = hasCompare ? pts((b) => b.compare ?? 0) : []
  const cmpLine = hasCompare ? smoothPath(cmpPtsRaw) : ''
  const cmpArea = hasCompare
    ? `${cmpLine} L${cmpPtsRaw[cmpPtsRaw.length - 1]!.x},${baseY} L${cmpPtsRaw[0]!.x},${baseY} Z`
    : ''

  const ticks = [maxV / 1.14, maxV / 2.28, 0].map((v) => ({ v, y: yOf(v) }))

  const fmtRange = (iso: string) => {
    const s = new Date(`${iso}T00:00:00Z`)
    if (d.granularity === 'daily') {
      return s.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
    }
    const e = new Date(s.getTime() + 6 * 86_400_000)
    return `${s.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })} – ${e.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}`
  }
  const xStep = Math.max(1, Math.ceil(n / 6))
  const xLabels = d.buckets
    .map((b, i) => ({ i, x: xOf(i), start: b.start }))
    .filter((b) => b.i % xStep === 0 || b.i === n - 1)
    .map((b) => ({
      x: b.x,
      anchor: b.i === 0 ? 'start' : b.i === n - 1 ? 'end' : 'middle',
      label: new Date(`${b.start}T00:00:00Z`).toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'short',
      }),
    }))

  const meta = d.buckets.map((b, i) => ({ i, x: xOf(i), label: fmtRange(b.start), ...b }))

  return { n, curLine, curArea, curPts, cmpLine, cmpArea, cmpPtsRaw, ticks, xLabels, meta, hasCompare, baseY }
})

const hoverIdx = ref<number | null>(null)
function onMove(evt: MouseEvent) {
  if (!chart.value) return
  const r = (evt.currentTarget as SVGElement).getBoundingClientRect()
  const x = ((evt.clientX - r.left) / r.width) * W
  let nearest = 0
  let min = Infinity
  for (const m of chart.value.meta) {
    const dd = Math.abs(m.x - x)
    if (dd < min) {
      min = dd
      nearest = m.i
    }
  }
  hoverIdx.value = nearest
}

const hover = computed(() =>
  hoverIdx.value !== null && chart.value ? chart.value.meta[hoverIdx.value] ?? null : null,
)
</script>

<template>
  <UiCard padding="p-5 md:p-6">
    <!-- Header: total + ranges -->
    <div class="flex items-start justify-between gap-4 mb-4 flex-wrap">
      <div class="min-w-0">
        <UiMonoLabel class="mb-1.5">Training volume</UiMonoLabel>
        <div class="font-display font-extrabold text-[30px] md:text-[34px] leading-none tracking-tight">
          {{ totalDisplay }}
        </div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mt-1.5">
          {{ currentRange }}
        </div>
      </div>

      <div v-if="chart?.hasCompare && compareDisplay" class="text-right min-w-0">
        <div class="flex items-center justify-end gap-2 mb-1.5">
          <span
            v-if="data?.totals.deltaPct !== null && data?.totals.deltaPct !== undefined"
            class="text-[11px] font-mono uppercase tracking-mono px-2 py-1 rounded-full"
            :class="data.totals.deltaPct >= 0 ? 'bg-positive-soft text-positive' : 'bg-warn-soft text-warn'"
          >
            {{ data.totals.deltaPct >= 0 ? '+' : '' }}{{ data.totals.deltaPct }}%
          </span>
        </div>
        <div class="font-display font-bold text-[20px] leading-none text-mute">
          {{ compareDisplay }}
        </div>
        <div class="flex items-center justify-end gap-1.5 text-[11px] font-mono uppercase tracking-mono text-mute-2 mt-1.5">
          <span class="w-3 h-[2px] inline-block rounded" :style="{ backgroundColor: lineColor, opacity: 0.4 }" />
          {{ data?.compareLabel }} · {{ compareRange }}
        </div>
      </div>
    </div>

    <!-- Controls — aligned in one tidy block -->
    <div class="flex flex-wrap items-center gap-x-2 gap-y-2 mb-4">
      <div class="card-tight inline-flex p-0.5">
        <button
          v-for="m in METRICS"
          :key="m.key"
          type="button"
          class="px-3 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
          :class="metric === m.key ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          @click="metric = m.key"
        >
          {{ m.label }}
        </button>
      </div>
      <div class="card-tight inline-flex p-0.5">
        <button
          v-for="s in SPORTS"
          :key="s.key"
          type="button"
          class="px-2.5 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
          :class="sport === s.key ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          @click="sport = s.key"
        >
          {{ s.label }}
        </button>
      </div>
      <div class="card-tight inline-flex p-0.5">
        <button
          v-for="r in RANGES"
          :key="r.key"
          type="button"
          class="px-2.5 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
          :class="range === r.key ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          @click="range = r.key"
        >
          {{ r.label }}
        </button>
      </div>
      <div class="card-tight inline-flex p-0.5 items-center">
        <span class="px-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">vs</span>
        <button
          v-for="c in COMPARES"
          :key="c.key"
          type="button"
          class="px-2.5 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
          :class="compare === c.key ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          @click="compare = c.key"
        >
          {{ c.label }}
        </button>
      </div>
    </div>

    <!-- Chart -->
    <div v-if="chart" class="relative">
      <svg
        :viewBox="`0 0 ${W} ${H}`"
        class="w-full h-auto"
        preserveAspectRatio="xMidYMid meet"
        @mousemove="onMove"
        @mouseleave="hoverIdx = null"
      >
        <defs>
          <linearGradient :id="`vol-cur-${sport}`" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" :stop-color="lineColor" stop-opacity="0.28" />
            <stop offset="100%" :stop-color="lineColor" stop-opacity="0.03" />
          </linearGradient>
        </defs>

        <!-- Y grid + right-side value labels -->
        <line
          v-for="t in chart.ticks"
          :key="`g-${t.v}`"
          :x1="PAD_L"
          :x2="W - PAD_R"
          :y1="t.y"
          :y2="t.y"
          stroke="var(--line)"
          stroke-width="1"
          :stroke-dasharray="t.v === 0 ? undefined : '2,4'"
        />
        <text
          v-for="t in chart.ticks"
          :key="`yl-${t.v}`"
          :x="W - PAD_R + 6"
          :y="t.y + 3"
          text-anchor="start"
          fill="var(--mute-2)"
          style="font-family: 'JetBrains Mono', monospace; font-size: 8px"
        >
          {{ Math.round(t.v) }}
        </text>

        <!-- Comparison area (lighter shade, behind) -->
        <template v-if="chart.hasCompare">
          <path :d="chart.cmpArea" :fill="lineColor" fill-opacity="0.08" />
          <path
            :d="chart.cmpLine"
            fill="none"
            :stroke="lineColor"
            stroke-opacity="0.4"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </template>

        <!-- Current area + line -->
        <path :d="chart.curArea" :fill="`url(#vol-cur-${sport})`" />
        <path
          :d="chart.curLine"
          fill="none"
          :stroke="lineColor"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />

        <!-- Hover guide + markers -->
        <template v-if="hover">
          <line
            :x1="hover.x"
            :x2="hover.x"
            :y1="PAD_T"
            :y2="chart.baseY"
            stroke="var(--ink)"
            stroke-width="1"
            stroke-dasharray="2,2"
            opacity="0.18"
          />
          <circle :cx="hover.x" :cy="chart.curPts[hover.i]!.y" r="3.5" :fill="lineColor" />
          <circle
            v-if="chart.hasCompare"
            :cx="hover.x"
            :cy="chart.cmpPtsRaw[hover.i]!.y"
            r="2.5"
            :fill="lineColor"
            fill-opacity="0.45"
          />
        </template>

        <!-- X labels (actual dates) -->
        <text
          v-for="(l, i) in chart.xLabels"
          :key="`xl-${i}`"
          :x="l.x"
          :y="H - 6"
          :text-anchor="l.anchor"
          fill="var(--mute-2)"
          style="font-family: 'JetBrains Mono', monospace; font-size: 8px"
        >
          {{ l.label }}
        </text>
      </svg>

      <!-- Hover tooltip -->
      <div
        v-if="hover"
        class="absolute top-1 left-1/2 -translate-x-1/2 card-tight px-3 py-2 text-[11px] font-mono leading-tight pointer-events-none min-w-[150px]"
      >
        <div class="text-mute uppercase tracking-mono mb-1.5">{{ hover.label }}</div>
        <div class="flex justify-between gap-4">
          <span class="text-mute">This block</span>
          <span class="text-ink-2 font-bold">{{ fmtValue(hover.current) }}</span>
        </div>
        <div v-if="chart.hasCompare" class="flex justify-between gap-4 mt-0.5">
          <span class="text-mute-2">{{ data?.compareLabel }}</span>
          <span class="text-mute-2 font-bold">{{ fmtValue(hover.compare ?? 0) }}</span>
        </div>
      </div>
    </div>

    <div v-else-if="!loading" class="py-10 text-center">
      <div class="text-[12px] font-mono uppercase tracking-mono text-mute-2 mb-2">No volume yet</div>
      <div class="text-[13px] text-mute leading-relaxed max-w-xs mx-auto">
        Sync activities to see your distance and time trends here.
      </div>
    </div>
  </UiCard>
</template>
