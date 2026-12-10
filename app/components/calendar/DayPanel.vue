<script setup lang="ts">
import type { ApiActivity, SportType } from '~~/shared/types/activity'
import { SPORT_LABELS } from '~~/shared/types/activity'
import { formatDistance, formatDuration, formatPace, formatSwimPacePer100m, isoToLocalDate, todayIso } from '~/composables/useFormat'
import { RACE_FLAG_ICON, type DayRace } from '~/utils/races'

type PlannedSession = {
  id: number
  sport: SportType
  title: string
  durationMin: number | null
  status: 'done' | 'missed' | 'upcoming'
  externalId: string | null
}

const props = defineProps<{
  date: string
  activities: ApiActivity[]
  planned?: PlannedSession[]
  races?: DayRace[]
}>()

const planned = computed(() => props.planned ?? [])
const races = computed(() => props.races ?? [])
const raceOnly = computed(() => races.value.length > 0 && props.activities.length === 0 && planned.value.length === 0)
const raceWhen = computed(() => {
  const days = Math.round((isoToLocalDate(props.date).getTime() - isoToLocalDate(todayIso()).getTime()) / 86_400_000)
  if (days === 0) return 'Race day'
  if (days < 0) return 'Raced'
  return days === 1 ? 'Race tomorrow' : `Race in ${days} days`
})

const PLANNED_STATUS: Record<PlannedSession['status'], { label: string; hex: string }> = {
  done: { label: 'Done', hex: 'var(--positive)' },
  missed: { label: 'Missed', hex: 'var(--warn)' },
  upcoming: { label: 'Planned', hex: 'var(--mute)' },
}

const dateLabel = computed(() => {
  const d = isoToLocalDate(props.date)
  return d.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' })
})
const isToday = computed(() => props.date === todayIso())

const totalDuration = computed(() => props.activities.reduce((s, a) => s + (a.durationSec ?? 0), 0))
const totalDistance = computed(() => props.activities.reduce((s, a) => s + (a.distanceM ?? 0), 0))
const totalLoad = computed(() => props.activities.reduce((s, a) => s + (a.trainingLoad ?? 0), 0))

function timeOfDay(iso: string | null) {
  if (!iso) return null
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
}

function mainMetric(a: ApiActivity): { value: string; label: string } | null {
  if (a.sport === 'bike' && a.avgPower) return { value: `${Math.round(a.avgPower)}W`, label: 'Avg' }
  if (a.sport === 'run' && a.paceSecondsPerKm) return { value: `${formatPace(a.paceSecondsPerKm)}/km`, label: 'Pace' }
  if (a.sport === 'swim' && a.avgSpeed) return { value: `${formatSwimPacePer100m(a.avgSpeed)}/100m`, label: 'Pace' }
  if (a.avgHr) return { value: `${Math.round(a.avgHr)} bpm`, label: 'Avg HR' }
  return null
}

// Sport order for displaying multi-sport days
const SPORT_PRIORITY: SportType[] = ['swim', 'bike', 'run', 'strength', 'ski', 'basketball', 'climbing', 'other']

const sportSummaries = computed(() => {
  const map = new Map<SportType, { duration: number; load: number }>()
  for (const a of props.activities) {
    const existing = map.get(a.sport) ?? { duration: 0, load: 0 }
    map.set(a.sport, {
      duration: existing.duration + (a.durationSec ?? 0),
      load: existing.load + (a.trainingLoad ?? 0),
    })
  }
  return SPORT_PRIORITY.filter((s) => map.has(s)).map((s) => ({
    sport: s,
    ...map.get(s)!,
  }))
})
</script>

<template>
  <div class="bg-card rounded-card border border-line overflow-hidden">
    <!-- Day header -->
    <div class="px-5 pt-5 pb-4" :class="raceOnly ? '' : 'border-b border-line'">
      <div class="flex items-start justify-between gap-3 mb-1">
        <div>
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">
            {{ isToday ? 'Today' : 'Selected day' }}
          </div>
          <h3 class="font-display font-extrabold text-[22px] md:text-[26px] leading-none tracking-tight">
            {{ dateLabel }}
          </h3>
        </div>
        <div
          v-if="activities.length > 0"
          class="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-ink text-bg text-[11px] font-mono uppercase tracking-mono shrink-0"
        >
          <span class="w-1.5 h-1.5 rounded-full bg-positive" />
          {{ activities.length }} session{{ activities.length !== 1 ? 's' : '' }}
        </div>
        <div
          v-else-if="planned.length > 0"
          class="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-dashed border-line text-[11px] font-mono uppercase tracking-mono text-mute shrink-0"
        >
          <span class="w-1.5 h-1.5 rounded-full border border-mute-2" />
          {{ planned.length }} planned
        </div>
        <div
          v-else-if="!races.length"
          class="px-3 py-1.5 rounded-full border border-line text-[11px] font-mono uppercase tracking-mono text-mute"
        >
          Rest
        </div>
      </div>

      <!-- Race banner -->
      <NuxtLink
        v-for="r in races"
        :key="r.id"
        :to="`/races/${r.id}`"
        class="mt-3 flex items-center gap-3 rounded-card-tight bg-accent text-bg px-3.5 py-3 hover:opacity-95 transition focus-coral"
      >
        <svg viewBox="0 0 24 24" class="w-6 h-6 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="RACE_FLAG_ICON" /></svg>
        <span class="min-w-0">
          <span class="block text-[11px] font-mono uppercase tracking-mono font-bold opacity-85">{{ raceWhen }}<template v-if="r.priority"> · {{ r.priority }} race</template></span>
          <span class="block font-display font-extrabold text-[17px] leading-tight truncate">{{ r.name }}</span>
          <span class="block text-[12px] opacity-85 truncate">{{ r.distanceLabel }}<template v-if="r.location"> · {{ r.location }}</template></span>
        </span>
      </NuxtLink>

      <!-- Sport pills (triathlon breakdown) -->
      <div v-if="sportSummaries.length > 0" class="flex gap-2 mt-3 flex-wrap">
        <div
          v-for="s in sportSummaries"
          :key="s.sport"
          class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-mono"
          :style="{ background: sportTint(s.sport, 0.07), border: `1px solid ${sportTint(s.sport, 0.16)}`, color: sportColor(s.sport) }"
        >
          <svg viewBox="0 0 24 24" class="w-3 h-3 shrink-0" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" :style="{ stroke: sportColor(s.sport) }">
            <path :d="sportIcon(s.sport)" />
          </svg>
          <span class="font-medium capitalize">{{ s.sport }}</span>
          <span class="opacity-60">{{ formatDuration(s.duration) }}</span>
        </div>
      </div>
    </div>

    <!-- Daily totals -->
    <div v-if="activities.length > 0" class="grid grid-cols-3 gap-0 border-b border-line">
      <div class="px-4 py-3 text-center border-r border-line/60">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Time</div>
        <div class="font-display font-bold text-[18px] leading-none">{{ formatDuration(totalDuration) }}</div>
      </div>
      <div class="px-4 py-3 text-center border-r border-line/60">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Distance</div>
        <div class="font-display font-bold text-[18px] leading-none">{{ formatDistance(totalDistance) }}</div>
      </div>
      <div class="px-4 py-3 text-center">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">TSS</div>
        <div class="font-display font-bold text-[18px] leading-none">{{ totalLoad > 0 ? Math.round(totalLoad) : '—' }}</div>
      </div>
    </div>

    <!-- Activity list (a race day with nothing else needs none) -->
    <div v-if="!raceOnly" class="p-3">
      <!-- Planned (planned ↔ actual overlay) -->
      <div v-if="planned.length" class="mb-3">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2 px-1">Planned</div>
        <ul class="space-y-2">
          <li v-for="ps in planned" :key="ps.id">
            <component
              :is="ps.externalId ? 'NuxtLink' : 'div'"
              :to="ps.externalId ? `/activities/${ps.externalId}` : undefined"
              class="flex items-center gap-3 rounded-card-tight border border-dashed border-line px-3 py-2.5"
              :class="ps.externalId ? 'hover:border-ink transition-colors' : ''"
            >
              <div class="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" :style="{ background: sportTint(ps.sport, 0.07) }">
                <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" :style="{ stroke: sportColor(ps.sport) }">
                  <path :d="sportIcon(ps.sport)" />
                </svg>
              </div>
              <div class="flex-1 min-w-0">
                <div class="text-[12.5px] font-medium text-ink-2 line-clamp-1 leading-snug">{{ ps.title }}</div>
                <div class="text-[11px] font-mono text-mute-2 mt-0.5 capitalize">
                  {{ ps.sport }}<span v-if="ps.durationMin"> · {{ formatDuration(ps.durationMin * 60) }}</span>
                </div>
              </div>
              <span class="chip font-mono shrink-0" :style="{ background: `color-mix(in srgb, ${PLANNED_STATUS[ps.status].hex} 9%, transparent)`, color: PLANNED_STATUS[ps.status].hex }">
                <span class="w-1.5 h-1.5 rounded-full" :style="{ background: PLANNED_STATUS[ps.status].hex }" />
                {{ PLANNED_STATUS[ps.status].label }}
              </span>
            </component>
          </li>
        </ul>
      </div>

      <div v-if="planned.length && activities.length" class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2 px-1">Completed</div>

      <!-- Empty state -->
      <div v-if="activities.length === 0 && planned.length === 0" class="py-10 text-center">
        <div class="w-12 h-12 rounded-full bg-bg flex items-center justify-center mx-auto mb-3">
          <svg class="w-6 h-6 text-mute-2" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M9.5 9.5h.01M14.5 9.5h.01M8 13.5c1 1.5 7 1.5 8 0" />
            <path stroke-linecap="round" d="M12 2a10 10 0 1 0 0 20A10 10 0 0 0 12 2z" />
          </svg>
        </div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1.5">Rest day</div>
        <div class="text-[12px] text-mute">Recovery is training too.</div>
      </div>

      <!-- Activity cards -->
      <ul v-if="activities.length" class="space-y-2">
        <li v-for="act in activities" :key="act.id">
          <NuxtLink
            :to="`/activities/${act.externalId}`"
            class="block rounded-card-tight border border-line hover:border-ink hover:shadow-sm transition-all group overflow-hidden"
          >
            <!-- Color bar -->
            <div class="h-[3px]" :style="{ background: sportColor(act.sport) }" />

            <div class="px-4 py-3">
              <!-- Header row -->
              <div class="flex items-start gap-2 mb-2">
                <!-- Sport icon badge -->
                <div
                  class="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                  :style="{ background: sportTint(act.sport, 0.08) }"
                >
                  <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" :style="{ stroke: sportColor(act.sport) }">
                    <path :d="sportIcon(act.sport)" />
                  </svg>
                </div>

                <div class="flex-1 min-w-0">
                  <div class="text-[13px] font-medium text-ink line-clamp-1 leading-snug group-hover:text-ink-2">
                    {{ act.title }}
                  </div>
                  <div class="text-[11px] font-mono text-mute-2 mt-0.5">
                    <span class="capitalize">{{ SPORT_LABELS[act.sport] }}</span>
                    <span v-if="timeOfDay(act.startTime)" class="ml-1.5">· {{ timeOfDay(act.startTime) }}</span>
                  </div>
                </div>

                <div class="shrink-0 flex flex-col items-end gap-0.5">
                  <span v-if="act.isRace" class="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[11px] font-mono uppercase tracking-mono font-bold">Race</span>
                  <span
                    v-if="act.linkedWorkoutTitle"
                    class="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[11px] font-mono uppercase tracking-mono font-bold"
                    :title="`Planned: ${act.linkedWorkoutTitle}`"
                  >Structured</span>
                  <svg class="w-3.5 h-3.5 text-mute-2 group-hover:text-ink transition-colors mt-1" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" d="m9 18 6-6-6-6" />
                  </svg>
                </div>
              </div>

              <!-- Metrics strip -->
              <div class="flex items-center gap-3 flex-wrap">
                <div v-if="act.durationSec" class="text-[11px] font-mono">
                  <span class="text-mute-2">Time</span>
                  <span class="text-ink-2 font-medium ml-1">{{ formatDuration(act.durationSec) }}</span>
                </div>
                <div v-if="act.distanceM" class="text-[11px] font-mono">
                  <span class="text-mute-2">Dist</span>
                  <span class="text-ink-2 font-medium ml-1">{{ formatDistance(act.distanceM) }}</span>
                </div>
                <template v-if="mainMetric(act)">
                  <div class="text-[11px] font-mono">
                    <span class="text-mute-2">{{ mainMetric(act)!.label }}</span>
                    <span class="text-ink font-bold ml-1">{{ mainMetric(act)!.value }}</span>
                  </div>
                </template>
                <div v-if="act.trainingLoad" class="ml-auto text-[11px] font-mono">
                  <span class="text-mute-2">TSS</span>
                  <span class="text-ink-2 font-bold ml-1">{{ Math.round(act.trainingLoad) }}</span>
                </div>
              </div>
            </div>
          </NuxtLink>
        </li>
      </ul>
    </div>
  </div>
</template>
