<script setup lang="ts">
/**
 * The session's remaining numbers in one calm grid: climbing, speed (or pace),
 * cadence, energy, temperature and the watch's training effect. Maxima come
 * from the full-resolution streams (client-side, after they load); everything
 * else renders with the page.
 */
import type { ActivityDetail, ActivityExtras, StreamsResponse } from '~~/server/services/replay/types'
import { fmtPace } from '~~/server/services/replay/analysis'

const props = defineProps<{
  activity: ActivityDetail
  extras: ActivityExtras
  maxima: StreamsResponse['maxima'] | null
  /** 2 for run files that record cadence per foot. */
  cadenceScale: number
}>()

const BENEFIT: Record<number, string> = { 1: 'Recovery', 2: 'Base', 3: 'Tempo', 4: 'Threshold', 5: 'VO₂max', 6: 'Anaerobic', 7: 'Sprint' }

type Item = { label: string; value: string; unit?: string; sub?: string }

const items = computed<Item[]>(() => {
  const a = props.activity
  const e = props.extras
  const m = props.maxima
  const out: Item[] = []
  const moving = a.movingTimeSec ?? a.durationSec
  const avgSpeed = a.distanceM && moving ? a.distanceM / moving : null

  if (a.elevationGainM && a.sport !== 'swim') {
    out.push({
      label: 'Elevation',
      value: `+${Math.round(a.elevationGainM)}`,
      unit: 'm',
      sub: e.elevationLossM ? `−${Math.round(e.elevationLossM)} m down` : undefined,
    })
  }

  if (a.sport === 'run' && avgSpeed) {
    out.push({
      label: 'Pace',
      value: fmtPace(avgSpeed, 'run'),
      unit: '/km',
      sub: m?.speed ? `fastest ${fmtPace(m.speed, 'run')}/km` : undefined,
    })
  } else if (a.sport !== 'swim' && avgSpeed) {
    out.push({
      label: 'Speed',
      value: (avgSpeed * 3.6).toFixed(1),
      unit: 'km/h',
      sub: m?.speed ? `max ${(m.speed * 3.6).toFixed(1)} km/h` : undefined,
    })
  }

  if (a.avgCadence && a.sport !== 'swim') {
    const unit = a.sport === 'run' ? 'spm' : 'rpm'
    const max = m?.cadence ? Math.round(m.cadence * (a.sport === 'run' && m.cadence < 120 ? 2 : 1)) : null
    out.push({
      label: 'Cadence',
      value: String(Math.round(a.avgCadence * props.cadenceScale)),
      unit,
      sub: max ? `max ${max} ${unit}` : undefined,
    })
  }

  if (a.calories || e.kj) {
    out.push({
      label: 'Energy',
      value: a.calories ? Math.round(a.calories).toLocaleString('en-US') : e.kj!.toLocaleString('en-US'),
      unit: a.calories ? 'kcal' : 'kJ',
      sub: a.calories && e.kj ? `${e.kj.toLocaleString('en-US')} kJ of work` : undefined,
    })
  }

  if (e.avgTempC !== null) {
    out.push({
      label: 'Temperature',
      value: String(Math.round(e.avgTempC)),
      unit: '°C',
      sub: e.minTempC !== null && e.maxTempC !== null ? `${Math.round(e.minTempC)} to ${Math.round(e.maxTempC)} °C` : undefined,
    })
  }

  return out
})

/**
 * Training effect (Garmin / Firstbeat, 0–5): a bare "2.8" means nothing to
 * most people, so it is drawn on its scale with the band names and read out
 * in one sentence: what this session did for fitness, and what it takes to
 * move the number.
 */
const TE_BANDS = ['No effect', 'Minor', 'Maintaining', 'Improving', 'Highly improving'] as const
const TE_SHORT: Record<(typeof TE_BANDS)[number], string> = { 'No effect': 'None', Minor: 'Minor', Maintaining: 'Maintain', Improving: 'Improve', 'Highly improving': 'High' }
function teBand(v: number): string {
  return v >= 5 ? 'Overreaching' : TE_BANDS[Math.min(4, Math.floor(v))]!
}
const te = computed(() => {
  const a = props.activity
  const aer = a.trainingEffectAerobic
  if (aer === null || aer === undefined) return null
  const an = a.trainingEffectAnaerobic ?? null
  const benefit = a.primaryBenefit !== null && a.primaryBenefit !== undefined ? (BENEFIT[a.primaryBenefit] ?? null) : null
  const parts: string[] = []
  if (aer < 1) parts.push('Too short or easy to change your aerobic fitness.')
  else if (aer < 2) parts.push('A light touch on aerobic fitness: recovery territory, which is fine on an easy day.')
  else if (aer < 3) parts.push('Kept your aerobic fitness where it is. It takes 3.0 or more to build it.')
  else if (aer < 4) parts.push('Built aerobic fitness: a productive session.')
  else if (aer < 5) parts.push('A big aerobic stimulus. Plan easy days after it so it turns into fitness.')
  else parts.push('More than the body can absorb right away. Recover well before the next hard day.')
  if (an !== null && an >= 2) parts.push(`The hard efforts also ${an >= 3 ? 'built' : 'kept up'} your top-end (anaerobic ${an.toFixed(1)}).`)
  if (benefit) parts.push(`The watch files it under ${benefit.toLowerCase()}.`)
  const rows = [{ key: 'Aerobic', value: aer }]
  if (an !== null) rows.push({ key: 'Anaerobic', value: an })
  return { rows, text: parts.join(' ') }
})
/** How much of segment `i` (0–4, one per point on the 0–5 scale) the value fills. */
function segFill(v: number, i: number): number {
  return Math.max(0, Math.min(1, v - i)) * 100
}
</script>

<template>
  <ActivityInsightCard v-if="items.length + (te ? 1 : 0) >= 2" eyebrow="Details">
    <dl class="grid grid-cols-2 gap-x-4 gap-y-4">
      <div v-for="it in items" :key="it.label" class="min-w-0">
        <dt class="text-[11px] font-mono uppercase tracking-mono text-mute">{{ it.label }}</dt>
        <dd class="mt-0.5 font-mono text-[17px] font-semibold leading-tight text-ink tnum">
          {{ it.value }}<span v-if="it.unit" class="ml-1 text-[11px] font-normal text-mute">{{ it.unit }}</span>
        </dd>
        <dd v-if="it.sub" class="mt-0.5 truncate text-[11px] font-mono text-mute-2 tnum" :title="it.sub">{{ it.sub }}</dd>
      </div>
    </dl>

    <div v-if="te" class="mt-5 border-t border-line pt-4">
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute"><MetricTerm k="training-effect">Training effect</MetricTerm> <span class="normal-case tracking-normal text-mute-2">· from the watch, 0–5</span></div>
      <div v-for="r in te.rows" :key="r.key" class="mt-2.5">
        <div class="flex items-baseline justify-between gap-2 text-[12px]">
          <span class="text-mute">{{ r.key }}</span>
          <span class="font-mono text-ink tnum"><span class="font-semibold">{{ r.value.toFixed(1) }}</span> · {{ teBand(r.value) }}</span>
        </div>
        <div class="mt-1 grid grid-cols-5 gap-[3px]" role="img" :aria-label="`${r.key} training effect ${r.value.toFixed(1)} of 5: ${teBand(r.value)}`">
          <div v-for="i in 5" :key="i" class="h-1.5 overflow-hidden rounded-full bg-line">
            <div class="h-full rounded-full bg-ink-2" :style="{ width: `${segFill(r.value, i - 1)}%` }" />
          </div>
        </div>
      </div>
      <div class="mt-1 grid grid-cols-5 gap-[3px] text-[10px] font-mono text-mute-2" aria-hidden="true">
        <span v-for="b in TE_BANDS" :key="b" class="truncate" :title="b">{{ TE_SHORT[b] }}</span>
      </div>
      <p class="mt-3 text-[12.5px] leading-relaxed text-ink-2">{{ te.text }}</p>
    </div>
  </ActivityInsightCard>
</template>
