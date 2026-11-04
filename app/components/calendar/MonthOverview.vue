<script setup lang="ts">
/**
 * The month at a glance: headline totals, how the time splits across sports,
 * and one card per sport with sessions, time, distance and load.
 */
import type { ApiActivity } from '~~/shared/types/activity'
import { formatDuration, formatDistance } from '~/composables/useFormat'
import { sportLabel } from '~/utils/sport'

const props = defineProps<{ activities: ApiActivity[]; monthAnchor: string }>()

type Totals = { duration: number; distance: number; load: number; count: number }
const empty = (): Totals => ({ duration: 0, distance: 0, load: 0, count: 0 })

const month = computed(() => {
  const [y, m] = props.monthAnchor.split('-').map(Number)
  const total = empty()
  const bySport = new Map<string, Totals>()
  for (const a of props.activities) {
    const [ay, am] = (a.date ?? '').split('-').map(Number)
    if (ay !== y || am !== m) continue
    const t = bySport.get(a.sport) ?? empty()
    for (const x of [t, total]) {
      x.duration += a.durationSec ?? 0
      x.distance += a.distanceM ?? 0
      x.load += a.trainingLoad ?? 0
      x.count++
    }
    bySport.set(a.sport, t)
  }
  const sports = [...bySport.entries()]
    .map(([sport, t]) => ({ sport, ...t, share: total.duration ? t.duration / total.duration : 0 }))
    .sort((a, b) => b.duration - a.duration)
  return { total, sports }
})

function dist(sport: string, m: number): string {
  if (!m) return '—'
  return sport === 'swim' ? `${(m / 1000).toFixed(m < 10_000 ? 2 : 1)} km` : formatDistance(m)
}
const monthName = computed(() =>
  new Date(`${props.monthAnchor}T00:00:00`).toLocaleDateString('en-US', { month: 'long' }),
)
</script>

<template>
  <div v-if="month.total.count > 0" class="bg-card rounded-card border border-line p-5">
    <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Month overview</div>
    <div class="font-display font-extrabold text-[22px] leading-none tracking-tight">{{ monthName }} in numbers</div>

    <!-- Headline numbers -->
    <dl class="mt-4 grid grid-cols-2 md:grid-cols-4 gap-2.5">
      <div class="bg-bg rounded-card-tight px-3.5 py-3">
        <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Sessions</dt>
        <dd class="font-display font-bold text-[22px] leading-none mt-1.5 tnum">{{ month.total.count }}</dd>
      </div>
      <div class="bg-bg rounded-card-tight px-3.5 py-3">
        <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Time</dt>
        <dd class="font-display font-bold text-[22px] leading-none mt-1.5 tnum">{{ formatDuration(month.total.duration) }}</dd>
      </div>
      <div class="bg-bg rounded-card-tight px-3.5 py-3">
        <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Distance</dt>
        <dd class="font-display font-bold text-[22px] leading-none mt-1.5 tnum">{{ formatDistance(month.total.distance) }}</dd>
      </div>
      <div class="bg-bg rounded-card-tight px-3.5 py-3">
        <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Load</dt>
        <dd class="font-display font-bold text-[22px] leading-none mt-1.5 tnum">{{ Math.round(month.total.load) }}</dd>
      </div>
    </dl>

    <!-- Time split -->
    <div
      class="mt-4 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-line"
      role="img"
      :aria-label="month.sports.map((s) => `${sportLabel(s.sport)} ${Math.round(s.share * 100)}%`).join(', ')"
    >
      <div
        v-for="s in month.sports"
        :key="s.sport"
        class="h-full first:rounded-l-full last:rounded-r-full"
        :style="{ width: `${s.share * 100}%`, background: sportColor(s.sport) }"
      />
    </div>

    <!-- One card per sport -->
    <ul class="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      <li
        v-for="s in month.sports"
        :key="s.sport"
        class="rounded-card-tight border border-line px-4 py-3.5"
        :style="{ borderLeft: `3px solid ${sportColor(s.sport)}` }"
      >
        <div class="flex items-center gap-2.5">
          <span
            class="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
            :style="{ background: sportTint(s.sport, 0.1) }"
          >
            <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" :style="{ stroke: sportColor(s.sport) }">
              <path :d="sportIcon(s.sport)" />
            </svg>
          </span>
          <span class="text-[13px] font-semibold" :style="{ color: sportColor(s.sport) }">{{ sportLabel(s.sport) }}</span>
          <span class="ml-auto text-[11px] font-mono text-mute tnum">{{ Math.round(s.share * 100) }}% of time</span>
        </div>
        <div class="mt-3 grid grid-cols-3 gap-2">
          <div>
            <div class="font-display font-bold text-[18px] leading-none tnum">{{ formatDuration(s.duration) }}</div>
            <div class="text-[10.5px] font-mono uppercase tracking-mono text-mute mt-1">time</div>
          </div>
          <div>
            <div class="font-display font-bold text-[18px] leading-none tnum">{{ dist(s.sport, s.distance) }}</div>
            <div class="text-[10.5px] font-mono uppercase tracking-mono text-mute mt-1">distance</div>
          </div>
          <div>
            <div class="font-display font-bold text-[18px] leading-none tnum">{{ s.count }}</div>
            <div class="text-[10.5px] font-mono uppercase tracking-mono text-mute mt-1">session{{ s.count === 1 ? '' : 's' }}</div>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
