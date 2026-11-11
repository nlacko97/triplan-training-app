<script setup lang="ts">
/** Expanded view of one day: every recorded field, deltas vs 7d / 60d baselines, sessions. */
import type { DayRef, HealthDay } from '~~/shared/health'
import { readinessState } from '~/composables/useReadiness'
import { SPORT_LABEL, SPORT_VAR, fmtNum, fmtSigned, fmtSleepH, statusColor } from './healthFormat'
import { formatDuration } from '~/composables/useFormat'

const props = defineProps<{ day: HealthDay }>()

type Row = { label: string; value: string; unit?: string; ref?: DayRef; dec: number; raw: number | null; lowerIsBetter?: boolean; scale?: number }

const vitals = computed<Row[]>(() => {
  const d = props.day
  return [
    { label: 'HRV (rMSSD)', value: fmtNum(d.hrv, 0), unit: 'ms', ref: d.refs.hrv, dec: 0, raw: d.hrv },
    { label: 'Resting HR', value: fmtNum(d.rhr, 0), unit: 'bpm', ref: d.refs.rhr, dec: 1, raw: d.rhr, lowerIsBetter: true },
    { label: 'Sleep', value: fmtSleepH(d.sleepSec), ref: d.refs.sleepSec, dec: 1, raw: d.sleepSec, scale: 1 / 60 },
    { label: 'Sleep score', value: fmtNum(d.sleepScore, 0), ref: d.refs.sleepScore, dec: 0, raw: d.sleepScore },
  ].filter((r) => r.raw !== null) as Row[]
})

/** Delta line: value minus reference, in the metric's own unit (minutes for sleep). */
function diff(r: Row, reference: number | null): string {
  if (r.raw === null || reference === null) return '—'
  const k = r.scale ?? 1
  const unit = r.label === 'Sleep' ? ' min' : r.unit ? ` ${r.unit}` : ''
  return `${fmtSigned((r.raw - reference) * k, r.label === 'Sleep' ? 0 : r.dec)}${unit}`
}

const others = computed(() => {
  const d = props.day
  const list: Array<[string, string]> = []
  if (d.weightKg !== null) list.push(['Weight', `${d.weightKg.toFixed(1)} kg`])
  if (d.vo2max !== null) list.push(['VO2max', d.vo2max.toFixed(1)])
  if (d.stress !== null) list.push(['Stress', fmtNum(d.stress, 0)])
  if (d.bodyBattery !== null) list.push(['Body battery', fmtNum(d.bodyBattery, 0)])
  if (d.spo2 !== null) list.push(['SpO2', `${fmtNum(d.spo2, 0)}%`])
  if (d.respiration !== null) list.push(['Respiration', `${fmtNum(d.respiration, 1)} /min`])
  if (d.steps !== null) list.push(['Steps', d.steps.toLocaleString('en-US')])
  if (d.sleepQuality !== null) list.push(['Sleep quality', `${d.sleepQuality} / 4 (1 = best)`])
  if (d.mood !== null) list.push(['Mood', `${d.mood} / 4 (1 = great)`])
  if (d.motivation !== null) list.push(['Motivation', `${d.motivation} / 4 (1 = high)`])
  if (d.soreness !== null) list.push(['Soreness', `${d.soreness} / 4`])
  if (d.fatigue !== null) list.push(['Fatigue', `${d.fatigue} / 4`])
  if (d.ctl !== null) list.push(['CTL (fitness)', d.ctl.toFixed(1)])
  if (d.atl !== null) list.push(['ATL (fatigue)', d.atl.toFixed(1)])
  list.push(['Training load', d.load > 0 ? String(d.load) : '0'])
  return list
})
const rs = computed(() => readinessState(props.day.readiness))
/** Vitals that have a Learn explainer. */
const TERM: Record<string, string> = { 'HRV (rMSSD)': 'hrv', 'Resting HR': 'resting-hr', Sleep: 'sleep-duration', 'Sleep score': 'sleep-score' }
</script>

<template>
  <div class="px-4 py-4 md:px-5 grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] bg-bg/60">
    <div class="space-y-4 min-w-0">
      <div v-if="day.readiness !== null" class="flex items-center gap-2 text-[12px]">
        <span class="w-2 h-2 rounded-full" :style="{ background: rs.color }" />
        <span class="font-medium">Readiness {{ day.readiness }}</span>
        <span class="text-mute">· {{ rs.label }}</span>
      </div>

      <div v-if="vitals.length" class="overflow-x-auto">
        <table class="w-full text-[12px] min-w-[420px]">
          <thead>
            <tr class="text-left text-[11px] font-mono uppercase tracking-mono text-mute-2">
              <th class="font-normal pb-1.5 pr-3">Metric</th>
              <th class="font-normal pb-1.5 pr-3">Today</th>
              <th class="font-normal pb-1.5 pr-3">vs 7-day avg</th>
              <th class="font-normal pb-1.5 pr-3">vs 60-day baseline</th>
              <th class="font-normal pb-1.5">Status</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in vitals" :key="r.label" class="border-t border-line/60">
              <td class="py-1.5 pr-3 text-mute"><MetricTerm v-if="TERM[r.label]" :k="TERM[r.label]!">{{ r.label }}</MetricTerm><template v-else>{{ r.label }}</template></td>
              <td class="py-1.5 pr-3 font-mono tnum">{{ r.value }}<span v-if="r.unit" class="text-mute-2 text-[11px] ml-1">{{ r.unit }}</span></td>
              <td class="py-1.5 pr-3 font-mono tnum text-mute">{{ r.ref ? diff(r, r.ref.mean7) : '—' }}</td>
              <td class="py-1.5 pr-3 font-mono tnum text-mute">
                {{ r.ref ? diff(r, r.ref.base60) : '—' }}
                <span v-if="r.ref?.deltaPct != null" class="text-mute-2">({{ fmtSigned(r.ref.deltaPct, 1) }}%)</span>
              </td>
              <td class="py-1.5">
                <span v-if="r.ref && r.ref.status !== 'unknown'" class="inline-flex items-center gap-1.5 text-[11px]" :style="{ color: statusColor(r.ref.status, r.lowerIsBetter) }">
                  <span class="w-1.5 h-1.5 rounded-full" :style="{ background: statusColor(r.ref.status, r.lowerIsBetter) }" />
                  {{ r.ref.status === 'normal' ? 'Normal' : r.ref.status === 'above' ? 'Above' : 'Below' }}
                  <span v-if="r.ref.z !== null" class="font-mono text-mute-2">{{ fmtSigned(r.ref.z, 1) }} SD</span>
                </span>
                <span v-else class="text-mute-2">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="text-[12px] text-mute-2">No vitals recorded this day.</p>

      <dl class="grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-2.5">
        <div v-for="[k, v] in others" :key="k" class="flex items-baseline justify-between gap-2 border-b border-line/50 pb-1.5">
          <dt class="text-[11px] font-mono uppercase tracking-mono text-mute truncate">{{ k }}</dt>
          <dd class="text-[12px] font-mono tnum">{{ v }}</dd>
        </div>
      </dl>

      <p v-if="day.notes" class="text-[12.5px] text-ink-2 leading-snug border-l-2 border-line pl-3 whitespace-pre-line">{{ day.notes }}</p>
    </div>

    <div class="min-w-0">
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-2">Sessions · load {{ day.load }}</div>
      <ul v-if="day.sessions.length" class="space-y-2">
        <li v-for="s in day.sessions" :key="s.externalId">
          <NuxtLink
            :to="`/activities/${s.externalId}`"
            class="flex items-center gap-3 card-tight px-3 py-2.5 hover:border-ink transition"
          >
            <span class="w-1.5 self-stretch rounded-full" :style="{ background: SPORT_VAR[s.sport] }" />
            <span class="min-w-0 flex-1">
              <span class="block text-[13px] font-medium truncate">{{ s.title || SPORT_LABEL[s.sport] }}</span>
              <span class="block text-[11px] font-mono text-mute-2">
                {{ SPORT_LABEL[s.sport] }}<template v-if="s.durationSec"> · {{ formatDuration(s.durationSec) }}</template><template v-if="s.load !== null"> · load {{ Math.round(s.load) }}</template>
              </span>
            </span>
            <span class="text-mute-2 text-[12px]">→</span>
          </NuxtLink>
        </li>
      </ul>
      <p v-else class="text-[12px] text-mute-2">Rest day — no sessions.</p>
    </div>
  </div>
</template>
