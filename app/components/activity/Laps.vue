<script setup lang="ts">
/**
 * Laps & intervals — a first-class, interactive table. Work efforts are
 * auto-detected (intervals.icu WORK/RECOVERY, else intensity clustering) and
 * summarised in the header; selecting a row zooms the canvas to it and
 * highlights it on the map. Runs get a km-splits view; swims read like a set
 * sheet (rep · distance · time · pace · rest).
 *
 * Every pace here is MOVING pace (distance ÷ moving time).
 */
import type { SportType } from '~~/shared/types/activity'
import type { LapStats, ReplayLap, Split } from '~~/server/services/replay/types'
import { repsPhrase, fmtClock, fmtPace, lapIntensity, type RepSummary } from '~~/server/services/replay/analysis'

export type LapSelection = { key: string; start: number; end: number; label: string }

const props = defineProps<{
  sport: SportType
  laps: ReplayLap[]
  splits: Split[]
  splitDistM: number
  work: Set<number>
  structured: boolean
  reps: RepSummary | null
  ftp: number | null
  selectedKey: string | null
  /** Lap under the replay cursor. */
  activeLap: number | null
}>()
const emit = defineEmits<{ select: [sel: LapSelection | null] }>()

const lapsAreSplits = computed(() => props.laps[0]?.source === 'splits')
const canSplits = computed(() => props.sport === 'run' && props.splits.length > 1 && !lapsAreSplits.value)
const view = ref<'laps' | 'splits'>('laps')
const filter = ref<'work' | 'all'>(props.structured ? 'work' : 'all')
watch(
  () => props.structured,
  (v) => {
    filter.value = v ? 'work' : 'all'
  },
)

type Row = {
  key: string
  idx: number
  name: string
  kind: 'work' | 'rest' | 'split'
  start: number
  end: number
  stats: LapStats
  restSec: number | null
}

const rows = computed<Row[]>(() => {
  if (view.value === 'splits' || (lapsAreSplits.value && props.splits.length)) {
    return props.splits.map((s, i) => {
      const { n, start, end, ...stats } = s
      const km = (n * props.splitDistM) / 1000
      return { key: `s${i}`, idx: i, name: s.distanceM && s.distanceM < props.splitDistM * 0.95 ? `${(((n - 1) * props.splitDistM + s.distanceM) / 1000).toFixed(1)}` : `${km}`, kind: 'split', start, end, stats, restSec: null }
    })
  }
  const workOrder = [...props.work].sort((a, b) => a - b)
  const out: Row[] = []
  props.laps.forEach((l, i) => {
    if (!l.stats) return
    const isWork = props.work.has(i)
    let restSec: number | null = null
    if (isWork && props.sport === 'swim') {
      const next = props.laps[i + 1]
      if (next && !props.work.has(i + 1)) restSec = Math.round(next.end - next.start)
    }
    const name = l.label ?? (isWork && props.structured ? `${workOrder.indexOf(i) + 1}` : `${i + 1}`)
    out.push({ key: `l${i}`, idx: i, name, kind: isWork && props.structured ? 'work' : props.structured ? 'rest' : 'split', start: l.start, end: l.end, stats: l.stats, restSec })
  })
  return filter.value === 'work' && props.structured ? out.filter((r) => r.kind === 'work') : out
})

// Intensity bar: relative to the hardest row shown.
function intensity(r: Row): number | null {
  return lapIntensity({ start: r.start, end: r.end, type: '', label: null, distanceM: null, source: 'intervals', stats: r.stats }, props.sport)
}
const maxIntensity = computed(() => Math.max(0, ...rows.value.map((r) => intensity(r) ?? 0)))
const minIntensity = computed(() => {
  const v = rows.value.map((r) => intensity(r)).filter((x): x is number => x !== null && x > 0)
  return v.length ? Math.min(...v) : 0
})
function barPct(r: Row): number {
  const v = intensity(r)
  if (v === null || maxIntensity.value <= 0) return 0
  const floor = minIntensity.value * 0.8
  return Math.max(4, ((v - floor) / (maxIntensity.value - floor)) * 100)
}

// ── formatting ───────────────────────────────────────────────────────────
const isPace = computed(() => props.sport === 'run' || props.sport === 'swim')
function dist(m: number | null): string {
  if (m === null) return '—'
  if (props.sport === 'swim') return `${m}`
  return (m / 1000).toFixed(2)
}
const distUnit = computed(() => (props.sport === 'swim' ? 'm' : 'km'))
function pace(st: LapStats): string {
  return st.avgSpeed ? fmtPace(st.avgSpeed, props.sport === 'swim' ? 'swim' : 'run') : '—'
}
function gap(st: LapStats): string {
  return st.gapSpeed ? fmtPace(st.gapSpeed, 'run') : '—'
}
function speed(st: LapStats): string {
  return st.avgSpeed ? (st.avgSpeed * 3.6).toFixed(1) : '—'
}
function n0(v: number | null): string {
  return v === null ? '—' : `${Math.round(v)}`
}
function cad(v: number | null): string {
  // Interval/stream run cadence is per foot (intervals.icu) — show steps/min.
  if (v === null) return '—'
  return `${Math.round(props.sport === 'run' && v < 120 ? v * 2 : v)}`
}
function pctFtp(st: LapStats): string {
  return st.avgPower && props.ftp ? `${Math.round((st.avgPower / props.ftp) * 100)}%` : '—'
}
function moving(st: LapStats, r: Row): string {
  return fmtClock(st.movingSec ?? r.end - r.start)
}
function stopped(st: LapStats): number {
  return st.movingSec !== null ? Math.max(0, st.elapsedSec - st.movingSec) : 0
}
const showGap = computed(() => props.sport === 'run' && rows.value.some((r) => r.stats.gapSpeed))
const showElev = computed(() => props.sport === 'run' && rows.value.some((r) => r.stats.elevDeltaM !== null))
const showPower = computed(() => rows.value.some((r) => r.stats.avgPower))
const showNp = computed(() => props.sport === 'bike' && rows.value.some((r) => r.stats.np))
const showCad = computed(() => props.sport !== 'swim' && rows.value.some((r) => r.stats.avgCadence))
const showHr = computed(() => rows.value.some((r) => r.stats.avgHr))

function rowLabel(r: Row): string {
  if (r.kind === 'split') return view.value === 'splits' || lapsAreSplits.value ? `Kilometre ${r.name}` : `Lap ${r.name}`
  return r.kind === 'work' ? `Interval ${r.name}` : `Lap ${r.name}`
}
function select(r: Row) {
  if (props.selectedKey === r.key) emit('select', null)
  else emit('select', { key: r.key, start: r.start, end: r.end, label: rowLabel(r) })
}

const summary = computed(() => {
  const r = props.reps
  if (!r || !props.structured) return null
  const parts: string[] = [repsPhrase(r)]
  if (props.sport === 'bike' && r.avgPower) parts.push(`${r.avgPower} W avg${r.pctThreshold ? ` · ${Math.round(r.pctThreshold * 100)}% FTP` : ''}`)
  else if (isPace.value && r.avgSpeed) parts.push(`${fmtPace(r.avgSpeed, props.sport === 'swim' ? 'swim' : 'run')}${props.sport === 'swim' ? '/100m' : '/km'} avg`)
  if (r.avgHr) parts.push(`${r.avgHr} bpm`)
  if (r.fadePct !== null) parts.push(r.fadePct <= -5 ? `faded ${Math.abs(r.fadePct).toFixed(0)}%` : 'consistent')
  return parts.join(' · ')
})
const title = computed(() => (props.sport === 'swim' ? 'Set' : props.structured ? 'Intervals' : lapsAreSplits.value ? 'Splits' : 'Laps'))
</script>

<template>
  <section aria-labelledby="laps-h">
    <div class="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div class="min-w-0">
        <h2 id="laps-h" class="font-display text-[22px] font-extrabold leading-none tracking-tight md:text-[26px]">{{ title }}</h2>
        <p v-if="summary" class="mt-1.5 text-[12px] font-mono text-ink-2 tnum">{{ summary }}</p>
        <p v-else class="mt-1.5 text-[12px] text-mute">Select a row to zoom the telemetry and highlight it on the map.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <div v-if="canSplits" class="flex rounded-full border border-line p-0.5" role="group" aria-label="Table view">
          <button v-for="v in (['laps', 'splits'] as const)" :key="v" type="button" class="rounded-full px-2.5 py-1 text-[11px] font-mono uppercase tracking-mono transition" :class="view === v ? 'bg-ink text-bg' : 'text-mute hover:text-ink'" :aria-pressed="view === v" @click="view = v; emit('select', null)">
            {{ v === 'laps' ? 'Laps' : `${splitDistM / 1000} km splits` }}
          </button>
        </div>
        <div v-if="structured && view === 'laps'" class="flex rounded-full border border-line p-0.5" role="group" aria-label="Rows shown">
          <button v-for="f in (['work', 'all'] as const)" :key="f" type="button" class="rounded-full px-2.5 py-1 text-[11px] font-mono uppercase tracking-mono transition" :class="filter === f ? 'bg-ink text-bg' : 'text-mute hover:text-ink'" :aria-pressed="filter === f" @click="filter = f">
            {{ f === 'work' ? 'Work only' : 'All laps' }}
          </button>
        </div>
      </div>
    </div>

    <div class="overflow-x-auto rounded-card border border-line bg-card">
      <table class="w-full border-collapse text-left">
        <caption class="sr-only">{{ title }} with moving time, distance and averages. Activate a row's button to zoom the telemetry to it.</caption>
        <thead>
          <tr class="border-b border-line text-[11px] font-mono uppercase tracking-mono text-mute">
            <th scope="col" class="w-12 py-2.5 pl-4 pr-2 font-medium">#</th>
            <th scope="col" class="px-2 py-2.5 text-right font-medium">Time</th>
            <th scope="col" class="px-2 py-2.5 text-right font-medium">{{ distUnit }}</th>
            <th v-if="isPace" scope="col" class="px-2 py-2.5 text-right font-medium">Pace</th>
            <th v-if="showGap" scope="col" class="hidden px-2 py-2.5 text-right font-medium sm:table-cell">GAP</th>
            <th v-if="sport === 'bike' && !showPower" scope="col" class="px-2 py-2.5 text-right font-medium">km/h</th>
            <th v-if="showPower" scope="col" class="px-2 py-2.5 text-right font-medium">Avg W</th>
            <th v-if="showNp" scope="col" class="hidden px-2 py-2.5 text-right font-medium md:table-cell">NP</th>
            <th v-if="showPower && ftp" scope="col" class="hidden px-2 py-2.5 text-right font-medium sm:table-cell">FTP</th>
            <th v-if="sport === 'swim'" scope="col" class="px-2 py-2.5 text-right font-medium">Rest</th>
            <th v-if="showHr" scope="col" class="px-2 py-2.5 text-right font-medium">HR</th>
            <th v-if="showCad" scope="col" class="hidden px-2 py-2.5 text-right font-medium md:table-cell">Cad</th>
            <th v-if="showElev" scope="col" class="hidden px-2 py-2.5 text-right font-medium md:table-cell">Elev Δ</th>
            <th scope="col" class="hidden w-[22%] py-2.5 pl-3 pr-4 font-medium sm:table-cell"><span class="sr-only">Relative intensity</span></th>
          </tr>
        </thead>
        <tbody class="text-[12.5px] font-mono tnum">
          <tr
            v-for="r in rows"
            :key="r.key"
            class="group cursor-pointer border-b border-line/70 transition-colors last:border-b-0"
            :class="[
              selectedKey === r.key ? 'bg-ink/[0.06]' : 'hover:bg-ink/[0.03]',
              r.kind === 'rest' ? 'text-mute' : 'text-ink',
            ]"
            @click="select(r)"
          >
            <th scope="row" class="py-2 pl-4 pr-2 font-normal">
              <button
                type="button"
                class="flex items-center gap-2 rounded focus-coral"
                :aria-pressed="selectedKey === r.key"
                :aria-label="`${rowLabel(r)}${selectedKey === r.key ? ' (selected — activate to clear)' : ''}`"
                @click.stop="select(r)"
              >
                <span
                  class="h-5 w-[3px] rounded-full"
                  :style="{ background: r.kind === 'work' ? sportColor(sport) : r.idx === activeLap && view === 'laps' ? 'var(--ink)' : 'var(--line)' }"
                  aria-hidden="true"
                />
                <span :class="r.kind === 'work' ? 'font-semibold' : ''">{{ r.name }}</span>
              </button>
            </th>
            <td class="px-2 py-2 text-right">
              {{ moving(r.stats, r) }}
              <span v-if="stopped(r.stats) >= 10" class="block text-[11px] text-mute-2" :title="`${fmtClock(stopped(r.stats))} stopped`">+{{ fmtClock(stopped(r.stats)) }} stop</span>
            </td>
            <td class="px-2 py-2 text-right">{{ dist(r.stats.distanceM) }}</td>
            <td v-if="isPace" class="px-2 py-2 text-right font-semibold">{{ pace(r.stats) }}</td>
            <td v-if="showGap" class="hidden px-2 py-2 text-right text-ink-2 sm:table-cell">{{ gap(r.stats) }}</td>
            <td v-if="sport === 'bike' && !showPower" class="px-2 py-2 text-right">{{ speed(r.stats) }}</td>
            <td v-if="showPower" class="px-2 py-2 text-right font-semibold">{{ n0(r.stats.avgPower) }}</td>
            <td v-if="showNp" class="hidden px-2 py-2 text-right md:table-cell">{{ n0(r.stats.np) }}</td>
            <td v-if="showPower && ftp" class="hidden px-2 py-2 text-right text-ink-2 sm:table-cell">{{ pctFtp(r.stats) }}</td>
            <td v-if="sport === 'swim'" class="px-2 py-2 text-right text-mute">{{ r.restSec === null ? '—' : r.restSec >= 60 ? fmtClock(r.restSec) : `${r.restSec}″` }}</td>
            <td v-if="showHr" class="px-2 py-2 text-right">{{ n0(r.stats.avgHr) }}</td>
            <td v-if="showCad" class="hidden px-2 py-2 text-right md:table-cell">{{ cad(r.stats.avgCadence) }}</td>
            <td v-if="showElev" class="hidden px-2 py-2 text-right md:table-cell">{{ r.stats.elevDeltaM === null ? '—' : `${r.stats.elevDeltaM > 0 ? '+' : ''}${r.stats.elevDeltaM}` }}</td>
            <td class="hidden py-2 pl-3 pr-4 sm:table-cell" aria-hidden="true">
              <div class="h-1.5 w-full rounded-full bg-line/60">
                <div class="h-full rounded-full" :style="{ width: `${barPct(r)}%`, background: r.kind === 'rest' ? 'var(--mute-2)' : sportColor(sport) }" />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
