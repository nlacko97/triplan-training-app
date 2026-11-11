<script setup lang="ts">
/**
 * Time in zone. Power and HR are intervals.icu's own zone times (so they match
 * the rest of the athlete's analysis); run pace uses the app's five pace zones
 * (Settings → Metrics), computed from the speed stream server-side, so the
 * page and Settings agree. Every row prints its range (W / bpm / pace) so the
 * zone number means something, and bars use the shared zone colours.
 */
import type { ActivityDetail, ActivityExtras, StreamsResponse } from '~~/server/services/replay/types'
import { fmtClock } from '~~/server/services/replay/analysis'
import { formatPaceSeconds } from '~~/shared/schemas/zones'

const props = defineProps<{
  activity: ActivityDetail
  extras: ActivityExtras
  ftp: number | null
  /** Run: time in the app's pace zones (null until streams load, or without a threshold pace). */
  paceZones?: StreamsResponse['paceZones']
  /**
   * Time in the app's HR zones. `undefined` while streams load (so the card
   * doesn't flash intervals.icu's zones first), null when unavailable (then
   * intervals.icu's zone times are the fallback).
   */
  hrZones?: StreamsResponse['hrZones']
}>()

type ZoneRow = { id: string; name: string; range: string | null; secs: number }
type ZoneSet = { key: 'power' | 'hr' | 'pace'; label: string; rows: ZoneRow[]; sweetSpot: number | null }

const POWER_NAMES = ['Recovery', 'Endurance', 'Tempo', 'Threshold', 'VO₂max', 'Anaerobic', 'Neuromuscular']
const HR_NAMES_7 = ['Recovery', 'Aerobic', 'Tempo', 'Sub-threshold', 'Super-threshold', 'Aerobic capacity', 'Anaerobic']
const HR_NAMES_5 = ['Recovery', 'Endurance', 'Tempo', 'Threshold', 'VO₂max']
const PACE_NAMES = ['Recovery', 'Endurance', 'Tempo', 'Threshold', 'VO₂max', 'Anaerobic', 'Sprint']

const sets = computed<ZoneSet[]>(() => {
  const a = props.activity
  const out: ZoneSet[] = []
  const pz = a.powerZoneTimesSec?.filter((z) => /^Z\d$/.test(z.id)) ?? []
  if (a.sport === 'bike' && pz.length && pz.some((z) => z.secs > 0)) {
    const pct = props.extras.powerZonesPct
    const ftp = props.ftp
    out.push({
      key: 'power',
      label: 'Power',
      rows: pz.map((z, i) => {
        let range: string | null = null
        if (pct && ftp) {
          const lo = i === 0 ? 0 : Math.round((pct[i - 1]! / 100) * ftp)
          const hi = pct[i]! >= 900 ? null : Math.round((pct[i]! / 100) * ftp)
          range = hi === null ? `${lo}+ W` : `${lo}–${hi} W`
        }
        return { id: z.id, name: POWER_NAMES[i] ?? z.id, range, secs: z.secs }
      }),
      sweetSpot: a.powerZoneTimesSec?.find((z) => z.id === 'SS')?.secs ?? null,
    })
  }
  const appHr = props.hrZones
  if (appHr?.some((z) => z.secs > 0)) {
    out.push({
      key: 'hr',
      label: 'Heart rate',
      rows: appHr.map((z, i) => ({
        id: `Z${i + 1}`,
        name: z.name.replace(/^Z\d\s*·\s*/, ''),
        range: z.high === null ? `${z.low}+ bpm` : z.low <= 0 ? `< ${z.high} bpm` : `${z.low}–${z.high} bpm`,
        secs: z.secs,
      })),
      sweetSpot: null,
    })
  }
  const hz = a.hrZoneTimesSec
  if (props.hrZones === null && hz && hz.some((s) => s > 0)) {
    const b = props.extras.hrZonesBpm
    const names = hz.length >= 7 ? HR_NAMES_7 : HR_NAMES_5
    out.push({
      key: 'hr',
      label: 'Heart rate',
      rows: hz.map((secs, i) => {
        let range: string | null = null
        if (b && b.length >= hz.length) range = i === 0 ? `< ${b[0]} bpm` : `${b[i - 1]}–${b[i]} bpm`
        return { id: `Z${i + 1}`, name: names[i] ?? `Z${i + 1}`, range, secs }
      }),
      sweetSpot: null,
    })
  }
  const app = props.paceZones
  if (a.sport === 'run' && app?.some((z) => z.secs > 0)) {
    out.push({
      key: 'pace',
      label: 'Pace',
      rows: app.map((z, i) => ({
        id: `Z${i + 1}`,
        name: z.name.replace(/^Z\d\s*·\s*/, ''),
        range: z.high === null ? `> ${formatPaceSeconds(z.low)}/km` : z.low <= 0 ? `< ${formatPaceSeconds(z.high)}/km` : `${formatPaceSeconds(z.high)}–${formatPaceSeconds(z.low)}`,
        secs: z.secs,
      })),
      sweetSpot: null,
    })
  }
  const qz = a.paceZoneTimesSec
  if (a.sport === 'swim' && qz && qz.some((s) => s > 0)) {
    out.push({ key: 'pace', label: 'Pace', rows: qz.map((secs, i) => ({ id: `Z${i + 1}`, name: PACE_NAMES[i] ?? `Z${i + 1}`, range: null, secs })), sweetSpot: null })
  }
  return out
})

const which = ref<'power' | 'hr' | 'pace'>('power')
watch(
  sets,
  (s) => {
    if (!s.find((x) => x.key === which.value) && s[0]) which.value = s[0].key
  },
  { immediate: true },
)
const set = computed(() => sets.value.find((s) => s.key === which.value) ?? sets.value[0] ?? null)
const total = computed(() => set.value?.rows.reduce((s, r) => s + r.secs, 0) ?? 0)
const maxSecs = computed(() => Math.max(1, ...(set.value?.rows.map((r) => r.secs) ?? [1])))

function share(r: ZoneRow): number {
  return total.value > 0 ? r.secs / total.value : 0
}

const split = computed(() => {
  const rows = set.value?.rows ?? []
  if (!rows.length || total.value <= 0) return null
  const easy = (rows[0]!.secs + (rows[1]?.secs ?? 0)) / total.value
  const mid = (rows[2]?.secs ?? 0) / total.value
  const hardSecs = rows.slice(3).reduce((s, r) => s + r.secs, 0)
  return { easy, mid, hard: hardSecs / total.value, hardSecs }
})

const tone = computed(() => 'neutral' as const)
// Rendered after the note so the labels can carry their explainers.
const pi = computed(() => {
  const v = props.activity.polarizationIndex
  return v && which.value !== 'pace' ? { v: v.toFixed(2), polarized: v >= 2 } : null
})
const note = computed(() => {
  const s = split.value
  if (!s) return ''
  const parts: string[] = []
  if (s.easy >= 0.8) parts.push('Almost all of it below tempo — a clean aerobic stimulus.')
  else if (s.hard >= 0.2) parts.push(`${fmtClock(s.hardSecs)} at or above threshold — a genuine quality stimulus.`)
  else if (s.mid >= 0.25) parts.push(`${Math.round(s.mid * 100)}% in Z3 — the grey zone: too hard to recover from quickly, too easy to drive threshold.`)
  else parts.push('Mixed intensity across the zones.')
  return parts.join(' ')
})
</script>

<template>
  <ActivityInsightCard v-if="set" eyebrow="Time in zone" :tone="tone" why="intensity-zones">
    <template #headline>
      {{ split ? Math.round(split.easy * 100) : 0 }}%<span class="ml-1.5 font-sans text-[14px] font-medium tracking-normal text-mute">easy · Z1–Z2</span>
    </template>
    <div v-if="sets.length > 1" class="mb-3 flex gap-1" role="group" aria-label="Zone model">
      <button
        v-for="z in sets"
        :key="z.key"
        type="button"
        class="rounded-full border px-2.5 py-0.5 text-[11px] font-mono uppercase tracking-mono transition"
        :class="which === z.key ? 'border-ink bg-ink text-bg' : 'border-line text-mute hover:text-ink'"
        :aria-pressed="which === z.key"
        @click="which = z.key"
      >
        {{ z.label }}
      </button>
    </div>
    <table class="w-full border-collapse">
      <caption class="sr-only">{{ set.label }} zones: time and share of the session</caption>
      <tbody>
        <tr v-for="(r, i) in set.rows" :key="r.id" class="text-[11px] font-mono tnum">
          <th scope="row" class="w-9 py-[3px] pr-2 text-left font-semibold text-ink">{{ r.id }}</th>
          <td class="max-w-0 w-[36%] py-[3px] pr-2 text-[11px]">
            <span class="block truncate" :class="r.range ? 'text-ink-2' : 'text-mute'" :title="r.range ? r.name : undefined">{{ r.range ?? r.name }}</span>
            <span v-if="r.range" class="sr-only">{{ r.name }}</span>
          </td>
          <td class="py-[3px] pr-3">
            <div class="h-[10px] rounded-[3px]" :style="{ width: `${Math.max(r.secs > 0 ? 2 : 0, (r.secs / maxSecs) * 100)}%`, background: zoneColor(i + 1) }" />
          </td>
          <td class="w-14 py-[3px] text-right text-ink-2">{{ r.secs > 0 ? fmtClock(r.secs) : '—' }}</td>
          <td class="w-10 py-[3px] text-right text-mute">{{ Math.round(share(r) * 100) }}%</td>
        </tr>
      </tbody>
    </table>
    <template #note>
      {{ note }}
      <template v-if="split && pi">{{ ' ' }}<MetricTerm k="polarization-index">Polarization index</MetricTerm> {{ pi.v }}{{ pi.polarized ? ' (polarized)' : '' }}.</template>
      <template v-if="split && set.sweetSpot">{{ ' ' }}<MetricTerm k="sweet-spot">Sweet spot</MetricTerm>: {{ fmtClock(set.sweetSpot) }}.</template>
    </template>
  </ActivityInsightCard>
</template>
