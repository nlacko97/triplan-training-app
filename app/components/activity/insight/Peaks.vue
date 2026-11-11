<script setup lang="ts">
/**
 * Peak efforts in this session. Ride: best mean power from 5 s to 2 h as a
 * column profile against FTP. Run / swim: fastest time over standard
 * distances. Computed server-side from full-resolution streams.
 */
import type { SportType } from '~~/shared/types/activity'
import type { ActivityExtras, PeakEfforts } from '~~/server/services/replay/types'
import { fmtClock, fmtPace, fmtRepDistance } from '~~/server/services/replay/analysis'

const props = defineProps<{
  sport: SportType
  peaks: PeakEfforts
  ftp: number | null
  thresholdSpeed: number | null
  extras: ActivityExtras
  /** Bike: 1 s max, normalized and average power for the session. */
  maxPower?: number | null
  np?: number | null
  avgPower?: number | null
}>()

/** Coggan upper bounds (% FTP) when intervals.icu sent no zones. */
const DEFAULT_PCT = [55, 75, 90, 105, 120, 150, 999]
/** Power zone (1-based) of a wattage, from the athlete's zones at the time. */
function powerZone(watts: number): number | null {
  if (!props.ftp) return null
  const pct = props.extras.powerZonesPct?.length ? props.extras.powerZonesPct : DEFAULT_PCT
  const i = pct.findIndex((p) => watts < (p / 100) * props.ftp!)
  return i === -1 ? pct.length : i + 1
}
const stats = computed(() =>
  [
    { label: 'Max', value: props.maxPower, term: null },
    { label: 'NP', value: props.np, term: 'np' },
    { label: 'Avg', value: props.avgPower, term: null },
    // The dashed line in the chart.
    { label: 'FTP ┄', value: props.ftp, term: 'ftp' },
  ].filter((x): x is { label: string; value: number; term: string | null } => typeof x.value === 'number' && x.value > 0),
)

function winLabel(s: number): string {
  if (s < 60) return `${s}s`
  if (s < 3600) return `${s / 60}m`
  return `${s / 3600}h`
}

const power = computed(() => props.peaks.power)
const maxW = computed(() => Math.max(1, ...power.value.map((p) => p.watts)))
const headlinePower = computed(() => {
  const p = power.value
  return p.find((x) => x.secs === 1200) ?? p.find((x) => x.secs === 300) ?? p[p.length - 1] ?? null
})

const dist = computed(() => props.peaks.distance)
const headlineDist = computed(() => {
  const d = dist.value
  return d.find((x) => x.meters === (props.sport === 'swim' ? 100 : 1000)) ?? d[0] ?? null
})

function pace(meters: number, secs: number): string {
  return fmtPace(meters / secs, props.sport === 'swim' ? 'swim' : 'run')
}
const unit = computed(() => (props.sport === 'swim' ? '/100m' : '/km'))
function distLabel(m: number): string {
  if (m === 1609) return 'Mile'
  if (m === 21097) return 'Half'
  return fmtRepDistance(m)
}

const note = computed(() => {
  if (props.sport === 'bike') {
    const h = headlinePower.value
    if (!h) return ''
    const parts: string[] = []
    if (props.ftp) parts.push(`Best ${winLabel(h.secs)} was ${Math.round((h.watts / props.ftp) * 100)}% of FTP (${props.ftp} W).`)
    if (props.extras.ftpUp) parts.push(`intervals.icu raised eFTP to ${props.extras.ftpUp.watts} W${props.extras.ftpUp.delta ? ` (+${props.extras.ftpUp.delta})` : ''} after this ride.`)
    return parts.join(' ')
  }
  const h = headlineDist.value
  if (!h || !props.thresholdSpeed) return ''
  const ratio = h.meters / h.secs / props.thresholdSpeed
  return `Best ${distLabel(h.meters)} at ${Math.round(ratio * 100)}% of threshold pace (${fmtPace(props.thresholdSpeed, props.sport === 'swim' ? 'swim' : 'run')}${unit.value}).`
})
</script>

<template>
  <ActivityInsightCard v-if="sport === 'bike' && power.length >= 3 && headlinePower" eyebrow="Peak power" why="power-curves">
    <template #headline>
      {{ headlinePower.watts }}<span class="ml-1 font-mono text-[12px] font-medium tracking-normal text-mute">W · best {{ winLabel(headlinePower.secs) }}</span>
      <span v-if="extras.ftpUp" class="ml-2 inline-flex translate-y-[-3px] items-center rounded-full bg-positive-soft px-2 py-0.5 align-middle font-mono text-[11px] font-bold uppercase tracking-mono text-positive">eFTP ↑ {{ extras.ftpUp.watts }}</span>
    </template>
    <div class="relative flex h-[112px] items-end gap-[3px]" role="img" :aria-label="`Best mean power: ${power.map((p) => `${winLabel(p.secs)} ${p.watts} watts`).join(', ')}`">
      <div
        v-if="ftp && ftp < maxW"
        class="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink/40"
        :style="{ bottom: `${(ftp / maxW) * 88 + 12}px` }"
        aria-hidden="true"
      >
      </div>
      <div v-for="p in power" :key="p.secs" class="flex min-w-0 flex-1 flex-col items-center justify-end">
        <span class="mb-0.5 text-[11px] font-mono text-ink-2 tnum">{{ p.watts }}</span>
        <div
          class="w-full rounded-t-[4px]"
          :title="powerZone(p.watts) ? `Z${powerZone(p.watts)}` : undefined"
          :style="{ height: `${(p.watts / maxW) * 88}px`, background: ftp ? zoneColor(powerZone(p.watts)) : sportColor('bike') }"
        />
        <span class="mt-1 text-[11px] font-mono text-mute tnum">{{ winLabel(p.secs) }}</span>
      </div>
    </div>
    <dl v-if="stats.length" class="mt-4 grid grid-cols-4 gap-3 border-t border-line pt-3">
      <div v-for="x in stats" :key="x.label">
        <dt class="text-[11px] font-mono uppercase tracking-mono text-mute"><MetricTerm v-if="x.term" :k="x.term">{{ x.label }}</MetricTerm><template v-else>{{ x.label }}</template></dt>
        <dd class="font-mono text-[15px] font-semibold text-ink tnum">{{ Math.round(x.value) }}<span class="ml-0.5 text-[11px] font-normal text-mute">W</span></dd>
      </div>
    </dl>
    <template #note>{{ note }}</template>
  </ActivityInsightCard>

  <ActivityInsightCard v-else-if="(sport === 'run' || sport === 'swim') && dist.length && headlineDist" eyebrow="Best efforts" why="power-curves">
    <template #headline>
      {{ pace(headlineDist.meters, headlineDist.secs) }}<span class="ml-1 font-mono text-[12px] font-medium tracking-normal text-mute">{{ unit }} · best {{ distLabel(headlineDist.meters) }}</span>
    </template>
    <table class="w-full border-collapse text-[11.5px] font-mono tnum">
      <caption class="sr-only">Fastest time over each distance in this session</caption>
      <thead>
        <tr class="text-[11px] uppercase tracking-mono text-mute">
          <th scope="col" class="pb-1.5 text-left font-medium">Distance</th>
          <th scope="col" class="pb-1.5 text-right font-medium">Time</th>
          <th scope="col" class="pb-1.5 text-right font-medium">Pace</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="d in dist" :key="d.meters" class="border-t border-line/70">
          <th scope="row" class="py-1.5 text-left font-medium text-ink">{{ distLabel(d.meters) }}</th>
          <td class="py-1.5 text-right text-ink-2">{{ fmtClock(d.secs) }}</td>
          <td class="py-1.5 text-right font-semibold text-ink">{{ pace(d.meters, d.secs) }}<span class="text-mute">{{ unit }}</span></td>
        </tr>
      </tbody>
    </table>
    <template #note>{{ note }}</template>
  </ActivityInsightCard>
</template>
