<script setup lang="ts">
import { sessionLogKey, type ApiPlanSession, type ApiSessionLogEntry } from '~~/shared/schemas/plan'

/**
 * 7-day strip with rich per-day visualisation:
 *  - weekday label + date number
 *  - mini intensity bar — height = total minutes, color = average intensity
 *  - sport dots (one per sport touched)
 *  - completion progress bar at the bottom
 *  - today is accent-bordered; focused day is filled with ink
 */
const props = defineProps<{
  weekStartDate: string
  sessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
  focusedDay: number
}>()
const emit = defineEmits<{ focus: [dayOfWeek: number] }>()

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const todayIso = computed(() => localTodayIso())

function intensityScore(s: ApiPlanSession): number {
  const t = s.target ?? {}
  if (typeof t.rpe === 'number') return t.rpe
  const zone = String(t.zone ?? '').toLowerCase()
  if (/z5|vo2|max/.test(zone)) return 9
  if (/z4|threshold|t-pace|css/.test(zone)) return 8
  if (/z3|tempo/.test(zone)) return 6
  if (/z2|endurance|aerobic/.test(zone)) return 4
  if (/z1|recovery|easy/.test(zone)) return 2
  return 5
}

const days = computed(() => {
  const start = new Date(`${props.weekStartDate}T00:00:00Z`)
  return DAY_NAMES.map((label, idx) => {
    const date = new Date(start)
    date.setUTCDate(date.getUTCDate() + idx)
    const iso = date.toISOString().slice(0, 10)
    const day = idx + 1
    const sessions = props.sessions.filter((s) => s.dayOfWeek === day)
    const training = sessions.filter((s) => s.type !== 'rest')
    const minutes = training.reduce((sum, s) => sum + (s.durationMin ?? 0), 0)
    const completed = training.filter(
      (s) => props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]?.status === 'completed',
    ).length
    const skipped = training.filter(
      (s) => props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]?.status === 'skipped',
    ).length
    const sports = Array.from(new Set(training.map((s) => s.type)))
    const isToday = iso === todayIso.value
    const isPast = iso < todayIso.value
    const avgIntensity =
      training.length === 0
        ? 0
        : training.reduce((sum, s) => sum + intensityScore(s) * (s.durationMin ?? 0), 0) /
          Math.max(1, minutes)
    const isDouble = training.length >= 2
    return {
      day,
      label,
      iso,
      dayLabel: date.getUTCDate(),
      sessions,
      training,
      minutes,
      hours: Math.round((minutes / 60) * 10) / 10,
      completed,
      skipped,
      sports,
      avgIntensity,
      isToday,
      isPast,
      isDouble,
    }
  })
})

const maxMinutes = computed(() => {
  let m = 0
  for (const d of days.value) m = Math.max(m, d.minutes)
  return Math.max(60, m)
})

function intensityColor(score: number): string {
  if (score >= 7.5) return 'var(--accent)' // hard / Z4+
  if (score >= 5.5) return 'var(--warn)' // tempo / Z3
  if (score >= 3) return 'var(--positive)' // endurance / Z2
  return 'var(--mute-2)' // recovery / Z1
}
</script>

<template>
  <div class="grid grid-cols-7 gap-1.5">
    <button
      v-for="day in days"
      :key="day.day"
      type="button"
      class="rounded-card-tight p-2.5 border text-left transition relative overflow-hidden min-h-[140px] flex flex-col"
      :class="[
        day.day === focusedDay
          ? 'border-ink bg-ink text-bg'
          : 'border-line bg-card hover:border-ink',
        day.isToday && day.day !== focusedDay ? 'border-accent' : '',
      ]"
      @click="emit('focus', day.day)"
    >
      <!-- Header: weekday + date -->
      <div class="flex items-baseline justify-between mb-1">
        <span
          class="text-[11px] font-mono uppercase tracking-mono"
          :class="day.day === focusedDay ? 'text-bg/70' : 'text-mute'"
        >
          {{ day.label }}
        </span>
        <span
          v-if="day.isToday"
          class="text-[11px] font-mono font-bold uppercase tracking-mono px-1.5 rounded-full"
          :class="day.day === focusedDay ? 'bg-bg/20 text-bg' : 'bg-accent text-bg'"
        >
          Now
        </span>
      </div>
      <div class="flex items-baseline gap-1 mb-2">
        <span class="font-display font-extrabold text-[18px] leading-none">{{ day.dayLabel }}</span>
        <span
          v-if="day.isDouble"
          class="text-[11px] font-mono uppercase tracking-mono font-bold ml-1 px-1 rounded"
          :class="day.day === focusedDay ? 'bg-accent text-bg' : 'bg-accent-soft text-accent'"
        >
          2×
        </span>
      </div>

      <!-- Intensity bar: vertical column showing relative volume, hue from avg intensity -->
      <div class="flex items-end gap-1 h-[44px] mb-2">
        <div
          class="flex-1 rounded-sm transition-all relative overflow-hidden"
          :class="day.day === focusedDay ? 'bg-bg/15' : 'bg-line'"
        >
          <div
            v-if="day.minutes > 0"
            class="absolute bottom-0 left-0 right-0 rounded-sm transition-all"
            :style="{
              height: `${Math.min(100, (day.minutes / maxMinutes) * 100)}%`,
              background: intensityColor(day.avgIntensity),
            }"
          />
          <span
            v-if="day.minutes === 0"
            class="absolute inset-0 flex items-center justify-center text-[11px] font-mono uppercase tracking-mono"
            :class="day.day === focusedDay ? 'text-bg/40' : 'text-mute-2'"
          >
            rest
          </span>
        </div>
      </div>

      <!-- Sport dots -->
      <div v-if="day.training.length > 0" class="flex flex-wrap gap-0.5 mb-1.5 min-h-[6px]">
        <span
          v-for="(sport, i) in day.sports"
          :key="i"
          class="w-1.5 h-1.5 rounded-full"
          :style="{ background: sportColor(sport) }"
        />
      </div>
      <div v-else class="min-h-[6px] mb-1.5" />

      <!-- Footer: hours + completion fraction -->
      <div class="text-[11px] font-mono leading-none flex items-center justify-between mt-auto">
        <span :class="day.day === focusedDay ? 'text-bg/80' : 'text-mute'">
          {{ day.hours > 0 ? `${day.hours}h` : '' }}
        </span>
        <span
          v-if="day.training.length > 0"
          class="text-[11px] font-mono"
          :class="day.day === focusedDay ? 'text-bg/80' : 'text-mute-2'"
        >
          {{ day.completed }}/{{ day.training.length }}
        </span>
      </div>

      <!-- Bottom completion bar -->
      <div
        v-if="day.training.length > 0"
        class="absolute bottom-0 left-0 right-0 h-0.5 bg-line/40"
      >
        <div
          class="h-full bg-positive transition-all duration-300"
          :style="{ width: `${(day.completed / day.training.length) * 100}%` }"
        />
      </div>
    </button>
  </div>
</template>
