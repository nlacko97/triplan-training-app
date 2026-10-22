<script setup lang="ts">
/**
 * The analysis canvas — one surface for the whole session: the stacked,
 * synchronised telemetry chart, the route map (when there is GPS) and the
 * replay transport, all reading ONE playhead.
 *
 *  - x-axis toggles time ↔ distance; metric chips toggle lanes
 *  - selecting a lap (here or in the laps table) zooms the chart to it and
 *    highlights it on the map; drag on the chart zooms to any range
 *  - a ghost (same route / any earlier session) adds dashed traces per lane,
 *    a second map dot and a live gap readout
 */
import type { SportType } from '~~/shared/types/activity'
import type { ReplayLap, StreamsResponse } from '~~/server/services/replay/types'
import {
  alignSeriesByDistance,
  distanceAtTime,
  fracAtTime,
  gapAt,
  timeAtDistance,
  timeAtFrac,
  trackDistance,
  type Track,
} from '~~/server/services/replay/align'
import { fmtClock, MOVING_MIN_MPS, MOVING_MIN_MPS_SWIM } from '~~/server/services/replay/analysis'
import type { Playhead, ReplaySpeed } from '~/composables/usePlayhead'
import type { TelemetryBand, TelemetryLane } from './TelemetryChart.vue'
import type { MapMetric } from './RouteMap.vue'
import type { GhostCandidate } from './GhostPicker.vue'
import { isoToLocalDate } from '~/composables/useFormat'

const props = defineProps<{
  activityId: string
  sport: SportType
  streams: StreamsResponse
  track: Track
  ph: Playhead
  laps: ReplayLap[]
  work: Set<number>
  /** Selected lap/split range (elapsed seconds) — zooms the chart, highlights the map. */
  selected: { start: number; end: number; label: string } | null
  activeLap: number | null
}>()
const emit = defineEmits<{ 'clear-selection': [] }>()

const api = useApi()
const s = computed(() => props.streams)
const n = computed(() => s.value.time.length)
const sampleSec = computed(() => (n.value > 1 ? s.value.totalSeconds / (n.value - 1) : 1))
const smoothK = (seconds: number) => Math.max(1, Math.round(seconds / sampleSec.value))

// ── metric series (moving-only pace/speed) ──────────────────────────────
const minSpeed = computed(() => (props.sport === 'swim' ? MOVING_MIN_MPS_SWIM : MOVING_MIN_MPS))
function paceSeries(vel: (number | null)[] | null | undefined): (number | null)[] | null {
  if (!vel) return null
  const per = props.sport === 'swim' ? 100 : 1000
  const cap = props.sport === 'swim' ? 300 : 900 // slower than 5:00/100m or 15:00/km = stopped/walking noise
  return vel.map((v) => (v != null && v >= minSpeed.value && per / v <= cap ? per / v : null))
}
function speedSeries(vel: (number | null)[] | null | undefined): (number | null)[] | null {
  if (!vel) return null
  return vel.map((v) => (v != null && v >= MOVING_MIN_MPS ? v * 3.6 : null))
}
const cadenceScale = computed(() => {
  // Running cadence arrives per-foot from most devices; show steps per minute.
  if (props.sport !== 'run' || !s.value.cadence) return 1
  const v = s.value.cadence.filter((c) => c > 0).sort((a, b) => a - b)
  return v.length && v[Math.floor(v.length / 2)]! < 120 ? 2 : 1
})
function cadSeries(c: (number | null)[] | null | undefined) {
  return c ? c.map((v) => (v != null && v > 0 ? v * cadenceScale.value : null)) : null
}
const isPace = computed(() => props.sport === 'run' || props.sport === 'swim')
const fmtP = (sec: number) => `${Math.floor(Math.round(sec) / 60)}:${String(Math.round(sec) % 60).padStart(2, '0')}`

type LaneDef = Omit<TelemetryLane, 'ghost'> & { ghostKey: 'power' | 'heartrate' | 'velocity' | 'altitude' | 'cadence'; defaultOn: boolean }
const laneDefs = computed<LaneDef[]>(() => {
  const st = s.value
  const out: LaneDef[] = []
  if (st.power && props.sport === 'bike') {
    out.push({ key: 'power', label: 'Power', unit: 'W', color: 'var(--warn)', values: st.power, height: 118, format: (v) => `${Math.round(v)}`, smooth: smoothK(10), ghostKey: 'power', defaultOn: true })
  }
  if (st.velocity && isPace.value) {
    out.push({
      key: 'pace',
      label: 'Pace',
      unit: props.sport === 'swim' ? '/100m' : '/km',
      color: 'var(--sport-swim)',
      values: paceSeries(st.velocity)!,
      invert: true,
      height: 118,
      format: fmtP,
      smooth: smoothK(props.sport === 'swim' ? 5 : 10),
      ghostKey: 'velocity',
      defaultOn: true,
    })
  }
  if (st.heartrate) {
    out.push({ key: 'hr', label: 'Heart rate', unit: 'bpm', color: 'var(--danger)', values: st.heartrate.map((v) => (v > 30 ? v : null)), height: 76, format: (v) => `${Math.round(v)}`, smooth: smoothK(4), ghostKey: 'heartrate', defaultOn: true })
  }
  if (st.velocity && !isPace.value) {
    out.push({ key: 'speed', label: 'Speed', unit: 'km/h', color: 'var(--sport-swim)', values: speedSeries(st.velocity)!, height: 70, format: (v) => v.toFixed(1), smooth: smoothK(10), ghostKey: 'velocity', defaultOn: props.sport !== 'bike' || !st.power })
  }
  // Skip cadence when it only covers a sliver of the session (pool drills, sensor drop-outs).
  if (st.cadence && st.cadence.filter((c) => c > 0).length > st.cadence.length * 0.3) {
    out.push({
      key: 'cadence',
      label: props.sport === 'swim' ? 'Stroke rate' : 'Cadence',
      unit: props.sport === 'bike' ? 'rpm' : 'spm',
      color: 'var(--positive)',
      values: cadSeries(st.cadence)!,
      height: 60,
      format: (v) => `${Math.round(v)}`,
      smooth: smoothK(10),
      ghostKey: 'cadence',
      defaultOn: props.sport === 'swim',
    })
  }
  if (st.altitude && props.sport !== 'swim' && !(Math.max(...st.altitude) - Math.min(...st.altitude) < 3)) {
    out.push({ key: 'elevation', label: 'Elevation', unit: 'm', color: 'var(--mute)', values: st.altitude, area: true, height: 54, format: (v) => `${Math.round(v)}`, ghostKey: 'altitude', defaultOn: true })
  }
  return out
})

const enabled = ref<Set<string>>(new Set())
watch(
  laneDefs,
  (defs) => {
    enabled.value = new Set(defs.filter((d) => d.defaultOn).map((d) => d.key))
  },
  { immediate: true },
)
function toggleLane(key: string) {
  const next = new Set(enabled.value)
  if (next.has(key)) {
    if (next.size > 1) next.delete(key)
  } else next.add(key)
  enabled.value = next
}

// ── x axis + zoom ────────────────────────────────────────────────────────
const hasDistance = computed(() => !!s.value.distance && (s.value.distance[s.value.distance.length - 1] ?? 0) > 200)
const xMode = ref<'time' | 'distance'>('time')
const xArr = computed(() => {
  if (xMode.value === 'distance' && s.value.distance) return s.value.distance
  const t0 = s.value.time[0] ?? 0
  return s.value.time.map((t) => t - t0)
})

const domain = ref<[number, number]>([0, 1])
const zoomedBy = ref<'lap' | 'brush' | null>(null)
watch(
  () => props.selected,
  (sel) => {
    const f: [number, number] | null = sel ? [fracAtTime(props.track, sel.start), fracAtTime(props.track, sel.end)] : null
    if (!f) {
      if (zoomedBy.value === 'lap') resetZoom()
      return
    }
    const pad = Math.max(0.004, (f[1] - f[0]) * 0.15)
    domain.value = [Math.max(0, f[0] - pad), Math.min(1, f[1] + pad)]
    zoomedBy.value = 'lap'
  },
)
function onZoom(r: [number, number]) {
  domain.value = r
  zoomedBy.value = 'brush'
  if (props.selected) emit('clear-selection')
}
function resetZoom() {
  domain.value = [0, 1]
  zoomedBy.value = null
}
const zoomLabel = computed(() => {
  if (!zoomedBy.value) return null
  if (zoomedBy.value === 'lap' && props.selected) return props.selected.label
  const a = timeAtFrac(props.track, domain.value[0])
  const b = timeAtFrac(props.track, domain.value[1])
  return `${fmtClock(a)}–${fmtClock(b)}`
})

function lapName(i: number): string {
  const l = props.laps[i]
  if (!l) return ''
  if (l.label) return l.label
  if (l.source === 'splits') return `Split ${i + 1}`
  if (props.work.has(i)) return `Interval ${[...props.work].sort((a, b) => a - b).indexOf(i) + 1}`
  return `Lap ${i + 1}`
}

// ── bands ────────────────────────────────────────────────────────────────
const bands = computed<TelemetryBand[]>(() =>
  props.laps.map((l, i) => ({
    f0: fracAtTime(props.track, l.start),
    f1: fracAtTime(props.track, l.end),
    kind: props.work.has(i) ? 'work' : l.source === 'splits' ? 'split' : 'rest',
    active: i === props.activeLap,
    selected: !!props.selected && Math.abs(props.selected.start - l.start) < 0.5 && Math.abs(props.selected.end - l.end) < 0.5,
  })),
)

// ── ghost ────────────────────────────────────────────────────────────────
const ghost = ref<GhostCandidate | null>(null)
const ghostStreams = ref<StreamsResponse | null>(null)
const ghostLoading = ref(false)
async function selectGhost(c: GhostCandidate | null) {
  ghost.value = c
  ghostStreams.value = null
  if (!c) return
  ghostLoading.value = true
  try {
    const res = await api<StreamsResponse>(`/api/activities/${c.externalId}/streams`)
    if (ghost.value?.externalId === c.externalId) ghostStreams.value = res
  } catch {
    if (ghost.value?.externalId === c.externalId) ghost.value = null
  } finally {
    ghostLoading.value = false
  }
}
const ghostTrack = computed<Track | null>(() =>
  ghostStreams.value && ghostStreams.value.time.length > 1 ? { time: ghostStreams.value.time, distance: ghostStreams.value.distance } : null,
)
function ghostLane(def: LaneDef): (number | null)[] | null {
  const g = ghostStreams.value
  if (!g || !ghostTrack.value) return null
  const raw = g[def.ghostKey]
  if (!raw) return null
  const aligned = alignSeriesByDistance(props.track, ghostTrack.value, raw)
  if (def.key === 'pace') return paceSeries(aligned)
  if (def.key === 'speed') return speedSeries(aligned)
  if (def.key === 'cadence') return cadSeries(aligned)
  if (def.key === 'hr') return aligned.map((v) => (v != null && v > 30 ? v : null))
  return aligned
}

const lanes = computed<TelemetryLane[]>(() =>
  laneDefs.value.filter((d) => enabled.value.has(d.key)).map((d) => ({ ...d, ghost: ghostLane(d) })),
)

const totalDist = computed(() => trackDistance(props.track))
function progressAt(tr: Track, sec: number): number {
  const d = totalDist.value ? distanceAtTime(tr, sec) : null
  return d !== null && totalDist.value ? Math.max(0, Math.min(1, d / totalDist.value)) : fracAtTime(tr, sec)
}
const ghostBar = computed(() => {
  if (!ghost.value || !ghostTrack.value) return null
  const t = props.ph.cursorT.value
  const g = t === null ? { meters: null, seconds: null } : gapAt(props.track, ghostTrack.value, t)
  return {
    label: isoToLocalDate(ghost.value.date).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }),
    gapSeconds: g.seconds,
    gapMeters: g.meters,
  }
})

// ── map ──────────────────────────────────────────────────────────────────
const hasMap = computed(() => !!s.value.latlng && s.value.latlng.length > 1)
const mapMetrics = computed<MapMetric[]>(() =>
  laneDefs.value
    .filter((d) => d.key !== 'cadence')
    .map((d) => ({ key: d.key, label: d.key === 'hr' ? 'HR' : d.label, series: d.values, color: d.key === 'elevation' ? 'var(--ink)' : d.color, invert: d.invert, format: d.format })),
)
const mapProgress = computed(() => (props.ph.cursorT.value !== null ? progressAt(props.track, props.ph.cursorT.value) : null))
const ghostProgress = computed(() => {
  const t = props.ph.cursorT.value
  if (t === null || !ghostTrack.value) return null
  const d = distanceAtTime(ghostTrack.value, t)
  return d !== null && totalDist.value ? Math.max(0, Math.min(1, d / totalDist.value)) : null
})
const mapLap = computed(() => {
  const l = props.selected
  return l ? { start: progressAt(props.track, l.start), end: progressAt(props.track, l.end) } : null
})
function seekProgress(p: number) {
  const sec = totalDist.value ? timeAtDistance(props.track, p * totalDist.value) : null
  props.ph.seek(sec ?? timeAtFrac(props.track, p))
}

// ── readouts ─────────────────────────────────────────────────────────────
const cursorDist = computed(() => (props.ph.cursorT.value !== null ? distanceAtTime(props.track, props.ph.cursorT.value) : null))
const lapLabel = computed(() => (props.activeLap !== null ? `${lapName(props.activeLap)} · ${props.activeLap + 1}/${props.laps.length}` : null))
const lapStarts = computed(() => props.laps.map((l) => l.start))

// Screen-reader readout: only when paused (no chatter during playback).
const srReadout = computed(() => {
  if (props.ph.playing.value) return ''
  const t = props.ph.t.value
  if (t === null) return ''
  const fi = fracAtTime(props.track, t) * (n.value - 1)
  const parts = [`Replay at ${fmtClock(t)}`]
  if (cursorDist.value !== null) parts.push(`${(cursorDist.value / 1000).toFixed(2)} kilometres`)
  for (const l of lanes.value) {
    const v = l.values[Math.round(fi)]
    if (v != null) parts.push(`${l.label} ${l.format(v)} ${l.unit}`)
  }
  return parts.join(', ')
})

// The playhead is a shared controller object (refs), not data — write through helpers.
function setHover(f: number | null) {
  const h = props.ph.hoverFrac
  h.value = f
}
function setSpeed(v: ReplaySpeed) {
  const sp = props.ph.speed
  sp.value = v
}

const chartLabel = computed(() => {
  const names = lanes.value.map((l) => l.label.toLowerCase()).join(', ')
  return `Stacked telemetry chart (${names}) over ${xMode.value}. Click to move the replay, drag to zoom. Lap details are in the laps table below.`
})

</script>

<template>
  <section aria-labelledby="canvas-h" class="rounded-card border border-line bg-card shadow-soft" :style="{ '--tl-band': sportColor(sport) }">
    <!-- header: title + lane toggles + axis toggle -->
    <div class="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-4 py-3 md:px-5">
      <h2 id="canvas-h" class="font-display text-[19px] font-extrabold leading-none tracking-tight">Telemetry</h2>
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Metrics shown">
        <button
          v-for="d in laneDefs"
          :key="d.key"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-mono uppercase tracking-mono transition"
          :class="enabled.has(d.key) ? 'border-ink/25 text-ink bg-bg' : 'border-line text-mute-2 hover:text-ink'"
          :aria-pressed="enabled.has(d.key)"
          @click="toggleLane(d.key)"
        >
          <span class="h-2 w-2 rounded-full" :style="{ background: enabled.has(d.key) ? d.color : 'var(--line)' }" aria-hidden="true" />
          {{ d.label }}
        </button>
      </div>
      <div v-if="hasDistance" class="ml-auto flex rounded-full border border-line p-0.5" role="group" aria-label="Horizontal axis">
        <button
          v-for="m in (['time', 'distance'] as const)"
          :key="m"
          type="button"
          class="rounded-full px-2.5 py-1 text-[11px] font-mono uppercase tracking-mono transition"
          :class="xMode === m ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          :aria-pressed="xMode === m"
          @click="xMode = m"
        >
          {{ m }}
        </button>
      </div>
    </div>

    <div class="grid gap-4 p-3 md:p-5" :class="hasMap ? 'lg:grid-cols-[minmax(0,1fr)_minmax(300px,38%)]' : ''">
      <div class="min-w-0">
        <div class="mb-2 flex h-6 items-center gap-2">
          <template v-if="zoomLabel">
            <span class="text-[11px] font-mono uppercase tracking-mono text-mute">Zoomed</span>
            <span class="truncate text-[11px] font-mono text-ink">{{ zoomLabel }}</span>
            <button type="button" class="ml-1 rounded-full border border-line px-2 py-0.5 text-[11px] font-mono uppercase tracking-mono text-mute transition hover:text-ink" @click="resetZoom(); emit('clear-selection')">
              Show all
            </button>
          </template>
          <span v-else class="hidden text-[11px] font-mono text-mute-2 md:inline">Click to place the replay · drag to zoom</span>
        </div>
        <ActivityTelemetryChart
          :lanes="lanes"
          :x="xArr"
          :x-mode="xMode"
          :domain="domain"
          :bands="bands"
          :cursor="ph.cursorFrac.value"
          :playhead="ph.playFrac.value"
          :label="chartLabel"
          @hover="setHover"
          @seek="ph.seekFrac($event)"
          @zoom="onZoom"
        />
      </div>
      <div v-if="hasMap" class="order-first h-[240px] sm:h-[300px] lg:order-none lg:h-auto lg:min-h-[360px]">
        <ActivityRouteMap
          :latlng="streams.latlng!"
          :metrics="mapMetrics"
          :progress="mapProgress"
          :ghost-progress="ghostProgress"
          :lap="mapLap"
          :follow="ph.playing.value"
          @seek="seekProgress"
        />
      </div>
    </div>

    <div class="border-t border-line px-3 py-3 md:px-5">
      <ActivityTransport
        :playing="ph.playing.value"
        :speed="ph.speed.value"
        :t="ph.cursorT.value"
        :duration="ph.duration.value"
        :distance-m="cursorDist"
        :lap-starts="lapStarts"
        :lap-label="lapLabel"
        :ghost="ghostBar"
        :sr-readout="srReadout"
        @toggle="ph.toggle()"
        @speed="setSpeed"
        @seek="ph.seek($event)"
      >
        <template #ghost>
          <ActivityGhostPicker :activity-id="activityId" :sport="sport" :selected="ghost" :loading="ghostLoading" @select="selectGhost" />
        </template>
      </ActivityTransport>
    </div>
  </section>
</template>
