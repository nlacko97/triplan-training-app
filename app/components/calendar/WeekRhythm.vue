<script setup lang="ts">
/**
 * Week rhythm — shows weekly training pattern as a 7-day bar chart.
 *
 * For the trailing 8 weeks (clamped to the data we have), computes average
 * training time per day-of-week. Reveals patterns ("you never train Mondays",
 * "Saturday is your big day") that single-week views don't.
 */
import type { ApiActivity, SportType } from '~~/shared/types/activity'
import { formatDuration, todayIso } from '~/composables/useFormat'

const props = defineProps<{
  activities: ApiActivity[]
}>()

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// Only look at last 8 weeks for "current rhythm"
const cutoffIso = computed(() => {
  const d = new Date()
  d.setDate(d.getDate() - 8 * 7)
  return localIsoDate(d)
})

type DayBar = {
  weekday: number
  label: string
  avgDuration: number
  totalDuration: number
  sportSeconds: Partial<Record<SportType, number>>
  workoutCount: number
  weeksObserved: number
}

const data = computed<DayBar[]>(() => {
  const cutoff = cutoffIso.value
  const today = todayIso()
  const rows = props.activities.filter((a) => a.date >= cutoff && a.date <= today)

  // Build per-day-of-week aggregates
  const byDay = new Map<number, { totalSec: number; count: number; sports: Partial<Record<SportType, number>>; weeks: Set<string> }>()
  for (const a of rows) {
    if (!a.date) continue
    const [y, m, d] = a.date.split('-').map(Number)
    const date = new Date(y!, m! - 1, d!)
    const wd = (date.getDay() + 6) % 7  // 0 = Mon
    const wkKey = `${y}-${Math.floor(date.getDate() / 7)}` // weekly bucket
    const cur = byDay.get(wd) ?? { totalSec: 0, count: 0, sports: {}, weeks: new Set<string>() }
    cur.totalSec += a.durationSec ?? 0
    cur.count++
    cur.weeks.add(wkKey)
    cur.sports[a.sport] = (cur.sports[a.sport] ?? 0) + (a.durationSec ?? 0)
    byDay.set(wd, cur)
  }

  // Number of weeks observed (so we can compute average)
  const weeksObserved = 8 // fixed window

  return WEEKDAYS.map((label, wd) => {
    const v = byDay.get(wd)
    return {
      weekday: wd,
      label,
      totalDuration: v?.totalSec ?? 0,
      avgDuration: v ? (v.totalSec / weeksObserved) : 0,
      sportSeconds: v?.sports ?? {},
      workoutCount: v?.count ?? 0,
      weeksObserved,
    }
  })
})

const maxAvg = computed(() => Math.max(60, ...data.value.map((d) => d.avgDuration)))

const insight = computed(() => {
  const days = data.value
  const restCandidate = days.reduce((m, d) => d.avgDuration < m.avgDuration ? d : m, days[0]!)
  const biggest = days.reduce((m, d) => d.avgDuration > m.avgDuration ? d : m, days[0]!)
  if (biggest.avgDuration < 60) return null
  if (restCandidate.avgDuration < biggest.avgDuration * 0.15) {
    return { tone: 'mute' as const, text: `Rest day pattern: ${restCandidate.label}s. Biggest day: ${biggest.label}.` }
  }
  return { tone: 'positive' as const, text: `Most consistent day: ${biggest.label} (avg ${formatDuration(biggest.avgDuration)}).` }
})

function topSport(day: DayBar): SportType | null {
  const entries = Object.entries(day.sportSeconds) as [SportType, number][]
  if (!entries.length) return null
  return entries.reduce((m, e) => e[1] > (day.sportSeconds[m] ?? 0) ? e[0] : m, entries[0]![0])
}

const todayWd = new Date().getDay()
const todayMondayWd = (todayWd + 6) % 7
</script>

<template>
  <div class="bg-card rounded-card border border-line p-5">
    <div class="flex items-end justify-between mb-4 flex-wrap gap-2">
      <div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Weekly rhythm</div>
        <div class="font-display font-extrabold text-[18px] leading-none tracking-tight">
          Your training pattern
        </div>
      </div>
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Last 8 weeks · avg per day</span>
    </div>

    <!-- 7 vertical bars -->
    <div class="grid grid-cols-7 gap-2 items-end" style="height: 140px">
      <div v-for="d in data" :key="d.weekday" class="flex flex-col items-center justify-end h-full relative">
        <!-- Value label above bar -->
        <div v-if="d.avgDuration > 0" class="text-[11px] font-mono font-bold text-ink-2 tabular-nums mb-1.5 leading-none">
          {{ formatDuration(d.avgDuration) }}
        </div>
        <div v-else class="text-[11px] font-mono text-mute-2 mb-1.5 leading-none">—</div>

        <!-- Bar -->
        <div
          class="w-full rounded-t-md transition-all duration-700 relative overflow-hidden"
          :style="{
            height: `${Math.max(d.avgDuration > 0 ? 6 : 0, (d.avgDuration / maxAvg) * 100)}%`,
            background: topSport(d) ? sportColor(topSport(d)!) : 'var(--line)',
          }"
        >
          <!-- Today indicator if this is today's weekday -->
          <div v-if="d.weekday === todayMondayWd" class="absolute inset-x-0 top-0 h-0.5 bg-accent" />
        </div>
      </div>
    </div>

    <!-- Day labels -->
    <div class="grid grid-cols-7 gap-2 mt-2">
      <div v-for="d in data" :key="`l-${d.weekday}`" class="text-center">
        <div
class="text-[11px] font-mono uppercase tracking-mono"
          :class="d.weekday === todayMondayWd ? 'text-accent font-bold' : d.avgDuration > 0 ? 'text-ink-2' : 'text-mute-2'">
          {{ d.label }}
        </div>
        <div v-if="d.workoutCount > 0" class="text-[11px] font-mono text-mute-2 mt-0.5 tabular-nums">
          {{ d.workoutCount }}×
        </div>
      </div>
    </div>

    <!-- Insight -->
    <p
v-if="insight" class="mt-4 pt-3 border-t border-line/50 text-[11px] font-mono leading-relaxed"
      :class="insight.tone === 'positive' ? 'text-positive' : 'text-mute-2'">
      <span class="text-[11px] uppercase tracking-mono mr-1.5 text-mute-2">Insight</span>
      {{ insight.text }}
    </p>
  </div>
</template>
