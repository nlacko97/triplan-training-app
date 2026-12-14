<script setup lang="ts">
/**
 * Training-volume chart. Self-contained: owns its metric / sport / range /
 * compare controls and fetches /api/stats/volume on change.
 *
 *   - Time (default) or load, stacked by sport. km only for one sport: a swim
 *     km and a bike km don't add up (data-understanding review, Nov 2026).
 *   - The bucket holding today is "so far" with a dashed ghost of the plan's
 *     total, so a Monday doesn't look like you stopped training.
 *   - The comparison period is a faint line over the bars.
 */
import { formatDistance, formatDuration } from '~/composables/useFormat'
import { sportLabel } from '~/utils/sport'

type StackSport = 'swim' | 'bike' | 'run' | 'other'
type Bucket = {
  start: string
  current: number
  compare: number | null
  bySport: Record<StackSport, number>
  partial: boolean
  planned: number | null
}
type Metric = 'time' | 'load' | 'distance'
type VolumeResponse = {
  metric: Metric
  sport: 'all' | 'swim' | 'bike' | 'run'
  range: 'week' | 'month' | '3m' | '6m' | 'ytd' | 'year'
  compare: 'none' | 'prev' | 'year1' | 'year2'
  granularity: 'daily' | 'weekly'
  from: string
  to: string
  compareFrom: string | null
  compareTo: string | null
  buckets: Bucket[]
  totals: { current: number; compare: number | null; deltaPct: number | null }
  compareLabel: string | null
  sportTotals: Record<'swim' | 'bike' | 'run', { hours: number; km: number; load: number }>
}

const api = useApi()
// Cached across navigation: a return visit shows the last copy at once while it refreshes.
const metric = usePageCache<Metric>('volume:metric', () => 'time')
const sport = usePageCache<VolumeResponse['sport']>('volume:sport', () => 'all')
const range = usePageCache<VolumeResponse['range']>('volume:range', () => '3m')
const compare = usePageCache<VolumeResponse['compare']>('volume:compare', () => 'none')
const data = usePageCache<VolumeResponse | null>('volume:data', () => null)
const loading = ref(false)

const STACK: StackSport[] = ['swim', 'bike', 'run', 'other']
const METRICS = [
  { key: 'time', label: 'Time' },
  { key: 'load', label: 'Load' },
  { key: 'distance', label: 'Km' },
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

// km across sports is meaningless: picking "All" leaves distance.
watch(sport, (s) => {
  if (s === 'all' && metric.value === 'distance') metric.value = 'time'
})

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
// Never awaited: an awaited load here holds up navigation to the whole page.
load()
watch([metric, sport, range, compare], () => load())

function fmtValue(v: number, m: Metric = data.value?.metric ?? 'time'): string {
  if (m === 'distance') return formatDistance(v * 1000)
  if (m === 'load') return Math.round(v).toLocaleString('en-US')
  return formatDuration(v * 3600)
}
const fmtDay = (iso: string | null) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }) : ''

const totalDisplay = computed(() => (data.value ? fmtValue(data.value.totals.current) : '—'))
const compareDisplay = computed(() => (data.value?.totals.compare != null ? fmtValue(data.value.totals.compare) : null))
const currentRange = computed(() => (data.value ? `${fmtDay(data.value.from)} – ${fmtDay(data.value.to)}` : ''))
const compareRange = computed(() => (data.value?.compareFrom ? `${fmtDay(data.value.compareFrom)} – ${fmtDay(data.value.compareTo)}` : ''))
const unitWord = computed(() => (data.value?.metric === 'load' ? 'load' : ''))

/** Per-sport line under the headline: hours + km for each sport, never a km sum. */
const sportRows = computed(() => {
  const t = data.value?.sportTotals
  if (!t) return []
  return (['swim', 'bike', 'run'] as const)
    .filter((k) => (sport.value === 'all' || sport.value === k) && (t[k].hours > 0 || t[k].km > 0))
    .map((k) => ({ sport: k, time: formatDuration(t[k].hours * 3600), km: t[k].km > 0 ? formatDistance(t[k].km * 1000) : null }))
})

const W = 600
const H = 180
const PAD_L = 8
const PAD_R = 40
const PAD_T = 18
const PAD_B = 22
const GAP = 1.5

/** Rect path with rounded top corners only (bars grow from the baseline). */
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h))
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`
}

const chart = computed(() => {
  const d = data.value
  if (!d || d.buckets.length === 0) return null
  const n = d.buckets.length
  const innerW = W - PAD_L - PAD_R
  const innerH = H - PAD_T - PAD_B
  const baseY = PAD_T + innerH
  const hasCompare = d.compare !== 'none'
  const vals = d.buckets.flatMap((b) => [b.current, b.planned ?? 0, hasCompare ? (b.compare ?? 0) : 0])
  const maxV = Math.max(d.metric === 'load' ? 10 : 0.5, ...vals) * 1.08
  const yOf = (v: number) => baseY - (v / maxV) * innerH
  const slot = innerW / n
  const bw = Math.min(24, Math.max(3, slot * 0.62))
  const cx = (i: number) => PAD_L + slot * (i + 0.5)

  const sportsShown: StackSport[] = d.sport === 'all' ? STACK : [d.sport]
  const bars = d.buckets.map((b, i) => {
    const x = cx(i) - bw / 2
    let acc = 0
    const raw = sportsShown
      .map((sp) => ({ sp, v: d.sport === 'all' ? b.bySport[sp] : b.current }))
      .filter((s) => s.v > 0)
    const segs = raw.map((s, k) => {
      const y0 = yOf(acc)
      acc += s.v
      const y1 = yOf(acc)
      const top = k === raw.length - 1
      const h = Math.max(0, y0 - y1 - (k > 0 ? GAP : 0))
      return { sport: s.sp, v: s.v, d: top ? topRounded(x, y1, bw, h, 3) : `M${x},${y1} h${bw} v${h} h${-bw} Z` }
    })
    const ghost = b.partial && b.planned !== null && b.planned > b.current
      ? { d: topRounded(x, yOf(b.planned), bw, baseY - yOf(b.planned), 3), y: yOf(b.planned) }
      : null
    return { i, x, cx: cx(i), segs, ghost, partial: b.partial, topY: yOf(Math.max(b.current, b.planned ?? 0)) }
  })

  const cmp = hasCompare
    ? d.buckets.map((b, i) => `${i === 0 ? 'M' : 'L'}${cx(i).toFixed(1)},${yOf(b.compare ?? 0).toFixed(1)}`).join(' ')
    : ''

  const full = d.buckets.filter((b) => !b.partial && b.current > 0)
  const avg = full.length ? full.reduce((a, b) => a + b.current, 0) / full.length : 0
  const ticks = [maxV / 1.08, maxV / 2.16].map((v) => ({ v, y: yOf(v) }))
  const step = Math.max(1, Math.ceil(n / 6))
  const xLabels = d.buckets
    .map((b, i) => ({ i, b }))
    .filter(({ i }) => i % step === 0 || i === n - 1)
    .filter(({ i }) => i === n - 1 || n - 1 - i >= step / 2)
    .map(({ i, b }) => ({ x: cx(i), anchor: i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle', label: b.partial ? (d.granularity === 'weekly' ? 'this wk' : 'today') : fmtDay(b.start) }))
  return { n, bars, cmp, hasCompare, baseY, avg, avgY: yOf(avg), ticks, xLabels, slot }
})

const partialBucket = computed(() => data.value?.buckets.find((b) => b.partial) ?? null)

const hoverIdx = ref<number | null>(null)
function onMove(evt: MouseEvent) {
  const c = chart.value
  if (!c) return
  const r = (evt.currentTarget as SVGElement).getBoundingClientRect()
  const x = ((evt.clientX - r.left) / r.width) * W
  hoverIdx.value = Math.max(0, Math.min(c.n - 1, Math.floor((x - PAD_L) / c.slot)))
}
const hover = computed(() => {
  if (hoverIdx.value === null || !data.value || !chart.value) return null
  const b = data.value.buckets[hoverIdx.value]
  if (!b) return null
  const s = new Date(`${b.start}T00:00:00Z`)
  const label =
    data.value.granularity === 'daily'
      ? fmtDay(b.start)
      : `${fmtDay(b.start)} – ${fmtDay(new Date(s.getTime() + 6 * 86_400_000).toISOString().slice(0, 10))}`
  return { ...b, label, leftPct: (chart.value.bars[hoverIdx.value]!.cx / W) * 100 }
})
</script>

<template>
  <UiCard padding="p-5 md:p-6">
    <div class="flex items-start justify-between gap-4 mb-3 flex-wrap">
      <div class="min-w-0">
        <UiMonoLabel class="mb-1.5">Training volume</UiMonoLabel>
        <div class="font-display font-extrabold text-[30px] md:text-[34px] leading-none tracking-tight">
          {{ totalDisplay }} <span v-if="unitWord" class="text-[14px] font-mono font-normal text-mute">{{ unitWord }}</span>
        </div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mt-1.5">{{ currentRange }}</div>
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
        <div class="font-display font-bold text-[20px] leading-none text-mute">{{ compareDisplay }}</div>
        <div class="flex items-center justify-end gap-1.5 text-[11px] font-mono uppercase tracking-mono text-mute-2 mt-1.5">
          <span class="w-3 h-[2px] inline-block rounded bg-mute" />
          {{ data?.compareLabel }} · {{ compareRange }}
        </div>
        <div class="text-[10.5px] font-mono text-mute-2 mt-1">to the same day</div>
      </div>
    </div>

    <!-- Per sport: km lives here, never summed across sports -->
    <ul v-if="sportRows.length" class="flex flex-wrap gap-x-4 gap-y-1 mb-4 text-[12px] font-mono tnum text-ink-2">
      <li v-for="r in sportRows" :key="r.sport" class="flex items-center gap-1.5">
        <span class="w-2 h-2 rounded-full" :style="{ background: sportColor(r.sport) }" />
        <span class="text-mute">{{ sportLabel(r.sport) }}</span>
        {{ r.time }}<span v-if="r.km" class="text-mute"> · {{ r.km }}</span>
      </li>
    </ul>

    <div class="flex flex-wrap items-center gap-x-2 gap-y-2 mb-4">
      <div class="card-tight inline-flex p-0.5" role="group" aria-label="Metric">
        <button
          v-for="m in METRICS"
          :key="m.key"
          type="button"
          class="px-3 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition disabled:opacity-40 disabled:cursor-not-allowed"
          :class="metric === m.key ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          :disabled="m.key === 'distance' && sport === 'all'"
          :title="m.key === 'distance' && sport === 'all' ? 'Pick one sport: a swim km and a bike km don\'t add up' : undefined"
          :aria-pressed="metric === m.key"
          @click="metric = m.key"
        >
          {{ m.label }}
        </button>
      </div>
      <div class="card-tight inline-flex p-0.5" role="group" aria-label="Sport">
        <button
          v-for="s in SPORTS"
          :key="s.key"
          type="button"
          class="px-2.5 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
          :class="sport === s.key ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          :aria-pressed="sport === s.key"
          @click="sport = s.key"
        >
          {{ s.label }}
        </button>
      </div>
      <div class="card-tight inline-flex p-0.5" role="group" aria-label="Range">
        <button
          v-for="r in RANGES"
          :key="r.key"
          type="button"
          class="px-2.5 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
          :class="range === r.key ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          :aria-pressed="range === r.key"
          @click="range = r.key"
        >
          {{ r.label }}
        </button>
      </div>
      <div class="card-tight inline-flex p-0.5 items-center" role="group" aria-label="Compare with">
        <span class="px-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">vs</span>
        <button
          v-for="c in COMPARES"
          :key="c.key"
          type="button"
          class="px-2.5 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
          :class="compare === c.key ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          :aria-pressed="compare === c.key"
          @click="compare = c.key"
        >
          {{ c.label }}
        </button>
      </div>
    </div>

    <div v-if="chart" class="relative">
      <p v-if="partialBucket" class="text-[11px] font-mono text-mute text-right mb-1 tnum">
        {{ data?.granularity === 'weekly' ? 'This week' : 'Today' }} so far {{ fmtValue(partialBucket.current) }}<template v-if="partialBucket.planned !== null"> · plan {{ fmtValue(partialBucket.planned) }} <span class="inline-block w-3 h-2 align-middle border border-dashed border-mute rounded-sm" aria-hidden="true" /></template>
      </p>
      <svg
        :viewBox="`0 0 ${W} ${H}`"
        class="w-full h-auto"
        role="img"
        :aria-label="`Training volume per ${data?.granularity === 'weekly' ? 'week' : 'day'}, total ${totalDisplay}`"
        @mousemove="onMove"
        @mouseleave="hoverIdx = null"
      >
        <line :x1="PAD_L" :x2="W - PAD_R" :y1="chart.baseY" :y2="chart.baseY" stroke="var(--line)" stroke-width="1" />
        <template v-for="t in chart.ticks" :key="`g-${t.v}`">
          <line :x1="PAD_L" :x2="W - PAD_R" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" opacity="0.6" />
          <text :x="W - PAD_R + 6" :y="t.y + 3" fill="var(--mute-2)" class="vol-tick">{{ fmtValue(t.v) }}</text>
        </template>

        <template v-if="chart.avg > 0">
          <line :x1="PAD_L" :x2="W - PAD_R" :y1="chart.avgY" :y2="chart.avgY" stroke="var(--mute)" stroke-width="1" opacity="0.5" />
          <text :x="W - PAD_R + 6" :y="chart.avgY + 3" fill="var(--mute)" class="vol-tick">avg</text>
        </template>

        <g v-for="b in chart.bars" :key="`b-${b.i}`" :opacity="hover && hoverIdx !== b.i ? 0.55 : 1">
          <path
            v-if="b.ghost"
            :d="b.ghost.d"
            fill="none"
            stroke="var(--mute)"
            stroke-width="1"
            stroke-dasharray="3 3"
          />
          <path v-for="s in b.segs" :key="s.sport" :d="s.d" :fill="sportColor(s.sport)" :fill-opacity="b.partial ? 0.75 : 1" />
        </g>

        <path v-if="chart.hasCompare" :d="chart.cmp" fill="none" stroke="var(--mute)" stroke-width="1.5" stroke-linejoin="round" opacity="0.7" />


        <text v-for="(l, i) in chart.xLabels" :key="`xl-${i}`" :x="l.x" :y="H - 6" :text-anchor="l.anchor" fill="var(--mute-2)" class="vol-tick">{{ l.label }}</text>
      </svg>

      <div
        v-if="hover"
        class="absolute top-0 card-tight shadow-lift px-3 py-2 text-[11px] font-mono leading-tight pointer-events-none min-w-[150px] -translate-x-1/2"
        :style="{ left: `${Math.min(82, Math.max(18, hover.leftPct))}%` }"
      >
        <div class="text-mute uppercase tracking-mono mb-1.5">{{ hover.label }}{{ hover.partial ? ' · so far' : '' }}</div>
        <div class="flex justify-between gap-4">
          <span class="text-mute">Total</span><span class="text-ink font-bold tnum">{{ fmtValue(hover.current) }}</span>
        </div>
        <template v-if="data?.sport === 'all'">
          <div v-for="sp in STACK.filter((k) => hover!.bySport[k] > 0)" :key="sp" class="flex justify-between gap-4 mt-0.5">
            <span class="flex items-center gap-1.5 text-mute"><span class="w-1.5 h-1.5 rounded-full" :style="{ background: sportColor(sp) }" />{{ sportLabel(sp) }}</span>
            <span class="text-ink-2 tnum">{{ fmtValue(hover.bySport[sp]) }}</span>
          </div>
        </template>
        <div v-if="hover.planned !== null" class="flex justify-between gap-4 mt-0.5 pt-1 border-t border-line/70">
          <span class="text-mute">Planned</span><span class="text-ink-2 tnum">{{ fmtValue(hover.planned) }}</span>
        </div>
        <div v-if="chart.hasCompare" class="flex justify-between gap-4 mt-0.5">
          <span class="text-mute-2">{{ data?.compareLabel }}</span><span class="text-mute-2 tnum">{{ fmtValue(hover.compare ?? 0) }}</span>
        </div>
      </div>
    </div>

    <div v-else-if="!loading" class="py-10 text-center">
      <div class="text-[12px] font-mono uppercase tracking-mono text-mute-2 mb-2">No volume yet</div>
      <div class="text-[13px] text-mute leading-relaxed max-w-xs mx-auto">Sync activities to see your time and load per sport here.</div>
    </div>
    <UiSkeleton v-else class="h-[220px]" />
  </UiCard>
</template>

<style scoped>
.vol-tick {
  font-family: 'JetBrains Mono', monospace;
  font-size: 8px;
  font-variant-numeric: tabular-nums;
}
</style>
