<script setup lang="ts">
/**
 * Month highlights — surface the standout sessions of the current month.
 *
 * Picks the best in each category that has at least one valid entry:
 *  - Longest distance
 *  - Hardest (highest TSS)
 *  - Fastest paced run (or fastest avg speed bike)
 *  - Most elevation (total gain in a single session)
 * Each card is a deep-link to the activity. Athletes love seeing their wins.
 */
import type { ApiActivity } from '~~/shared/types/activity'
import { formatDistance, formatDuration, formatPace, isoToLocalDate } from '~/composables/useFormat'

const props = defineProps<{
  activities: ApiActivity[]
  monthAnchor: string
}>()

const monthRows = computed(() => {
  const [y, m] = props.monthAnchor.split('-').map(Number)
  return props.activities.filter((a) => {
    const [ay, am] = (a.date ?? '').split('-').map(Number)
    return ay === y && am === m && (a.durationSec ?? 0) > 60
  })
})

type Highlight = {
  key: 'longest' | 'hardest' | 'fastest' | 'climb' | 'peakHr'
  title: string
  metric: string
  metricUnit: string
  context: string
  activity: ApiActivity
  accent: string
}

const highlights = computed<Highlight[]>(() => {
  const rows = monthRows.value
  if (!rows.length) return []
  const out: Highlight[] = []

  // Longest distance
  const longest = rows.reduce<ApiActivity | null>((best, a) =>
    (a.distanceM ?? 0) > (best?.distanceM ?? 0) ? a : best, null)
  if (longest && (longest.distanceM ?? 0) > 0) {
    out.push({
      key: 'longest',
      title: 'Longest session',
      metric: formatDistance(longest.distanceM),
      metricUnit: '',
      context: `${formatDuration(longest.durationSec)} · ${longest.sport}`,
      activity: longest,
      accent: sportColor(longest.sport),
    })
  }

  // Hardest by TSS
  const hardest = rows.reduce<ApiActivity | null>((best, a) =>
    (a.trainingLoad ?? 0) > (best?.trainingLoad ?? 0) ? a : best, null)
  if (hardest && (hardest.trainingLoad ?? 0) > 30) {
    out.push({
      key: 'hardest',
      title: 'Hardest effort',
      metric: Math.round(hardest.trainingLoad!).toString(),
      metricUnit: 'TSS',
      context: `${hardest.sport} · ${formatDuration(hardest.durationSec)}`,
      activity: hardest,
      accent: 'var(--accent)',
    })
  }

  // Fastest run
  const runs = rows.filter((a) => a.sport === 'run' && (a.paceSecondsPerKm ?? Infinity) > 0)
  const fastestRun = runs.reduce<ApiActivity | null>((best, a) =>
    (a.paceSecondsPerKm ?? Infinity) < (best?.paceSecondsPerKm ?? Infinity) ? a : best, null)
  if (fastestRun?.paceSecondsPerKm) {
    out.push({
      key: 'fastest',
      title: 'Fastest run pace',
      metric: formatPace(fastestRun.paceSecondsPerKm),
      metricUnit: '/km',
      context: `${formatDistance(fastestRun.distanceM)} run`,
      activity: fastestRun,
      accent: SPORT_COLOR.run,
    })
  } else {
    // Fastest bike by avg speed
    const bikes = rows.filter((a) => a.sport === 'bike' && (a.avgSpeed ?? 0) > 0)
    const fastestBike = bikes.reduce<ApiActivity | null>((best, a) =>
      (a.avgSpeed ?? 0) > (best?.avgSpeed ?? 0) ? a : best, null)
    if (fastestBike?.avgSpeed) {
      out.push({
        key: 'fastest',
        title: 'Fastest avg speed',
        metric: (fastestBike.avgSpeed * 3.6).toFixed(1),
        metricUnit: 'km/h',
        context: `${formatDistance(fastestBike.distanceM)} bike`,
        activity: fastestBike,
        accent: SPORT_COLOR.bike,
      })
    }
  }

  // Most elevation gain in one session (total gain, not an isolated climb)
  const climbers = rows.filter((a) => (a.elevationGainM ?? 0) > 50)
  const biggestClimb = climbers.reduce<ApiActivity | null>((best, a) =>
    (a.elevationGainM ?? 0) > (best?.elevationGainM ?? 0) ? a : best, null)
  if (biggestClimb && (biggestClimb.elevationGainM ?? 0) > 100) {
    out.push({
      key: 'climb',
      title: 'Most elevation',
      metric: Math.round(biggestClimb.elevationGainM!).toString(),
      metricUnit: 'm',
      context: `${biggestClimb.sport} · ${formatDistance(biggestClimb.distanceM)}`,
      activity: biggestClimb,
      accent: 'var(--warn)',
    })
  }

  // Peak HR
  const peakHr = rows.reduce<ApiActivity | null>((best, a) =>
    (a.maxHr ?? 0) > (best?.maxHr ?? 0) ? a : best, null)
  if (peakHr && (peakHr.maxHr ?? 0) > 0 && out.length < 4) {
    out.push({
      key: 'peakHr',
      title: 'Top heart rate',
      metric: Math.round(peakHr.maxHr!).toString(),
      metricUnit: 'bpm',
      context: `${peakHr.sport} · ${formatDuration(peakHr.durationSec)}`,
      activity: peakHr,
      accent: '#CC2222',
    })
  }

  return out.slice(0, 4)
})

function shortDate(iso: string): string {
  return isoToLocalDate(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
}
</script>

<template>
  <div v-if="highlights.length > 0" class="bg-card rounded-card border border-line p-5">
    <div class="flex items-center justify-between mb-4">
      <div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">This month's highlights</div>
        <div class="font-display font-extrabold text-[18px] leading-none tracking-tight">Standout sessions</div>
      </div>
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Top {{ highlights.length }}</span>
    </div>

    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <NuxtLink
        v-for="h in highlights" :key="h.key"
        :to="`/activities/${h.activity.externalId}`"
        class="group block rounded-card-tight border border-line bg-bg/30 p-3 hover:bg-card hover:shadow-sm hover:-translate-y-0.5 transition-all"
        :style="{ borderLeftWidth: '3px', borderLeftColor: h.accent }"
      >
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1.5 leading-tight">{{ h.title }}</div>
        <div class="flex items-baseline gap-1 mb-2">
          <span class="font-display font-extrabold text-[22px] leading-none tabular-nums" :style="{ color: h.accent }">
            {{ h.metric }}
          </span>
          <span v-if="h.metricUnit" class="text-[11px] font-mono text-mute">{{ h.metricUnit }}</span>
        </div>
        <div class="text-[11px] font-mono text-mute capitalize truncate">{{ h.context }}</div>
        <div class="flex items-center justify-between mt-2 pt-2 border-t border-line/40">
          <span class="text-[11px] font-mono text-mute-2 truncate">{{ shortDate(h.activity.date) }}</span>
          <svg class="w-3 h-3 text-mute-2 group-hover:text-ink transition-colors" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" d="m9 18 6-6-6-6" />
          </svg>
        </div>
      </NuxtLink>
    </div>
  </div>
</template>
