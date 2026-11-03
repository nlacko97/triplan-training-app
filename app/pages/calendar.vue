<script setup lang="ts">
import type { ApiActivity, SportType } from '~~/shared/types/activity'
import { sessionLogKey, type ApiPlan, type ApiPlanSession } from '~~/shared/schemas/plan'
import { todayIso, formatDuration, formatDistance } from '~/composables/useFormat'

definePageMeta({ middleware: 'auth' })

const api = useApi()

const today = todayIso()
const monthAnchor = ref(`${today.slice(0, 7)}-01`)
const selectedDate = ref<string>(today)

type SyncStatus = { connected: boolean; lastSync: string | null }
const syncStatus = ref<SyncStatus | null>(null)
const activities = ref<ApiActivity[]>([])
const plan = ref<ApiPlan | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)

const queryRange = computed(() => {
  const [y, m] = monthAnchor.value.split('-').map(Number)
  const from = new Date(y!, m! - 1, 1)
  from.setDate(from.getDate() - 14) // covers the previous week of the first grid row
  const to = new Date(y!, m!, 0)
  to.setDate(to.getDate() + 14)
  return { from: localIsoDate(from), to: localIsoDate(to) }
})

async function loadStatus() {
  try {
    // Either source fills the calendar: intervals.icu, or Garmin direct (Garmin-only athletes).
    const [icu, garmin] = await Promise.all([
      api<SyncStatus>('/api/sync/intervals-icu/status'),
      api<{ connected: boolean }>('/api/sync/garmin/status').catch(() => null),
    ])
    syncStatus.value = { ...icu, connected: icu.connected || !!garmin?.connected }
  } catch {
    // ignore
  }
}

async function loadActivities() {
  loading.value = true
  error.value = null
  try {
    const range = queryRange.value
    const data = await api<{ activities: ApiActivity[] }>('/api/activities', {
      query: { from: range.from, to: range.to, limit: 500 },
    })
    activities.value = data.activities
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load activities.'
  } finally {
    loading.value = false
  }
}

async function loadPlan() {
  try {
    const r = await api<{ plan: ApiPlan | null }>('/api/plan/active')
    plan.value = r.plan
  } catch {
    // non-blocking — calendar still renders synced activities without a plan
  }
}

await Promise.all([loadStatus(), loadActivities(), loadPlan()])
watch(monthAnchor, () => loadActivities())

/* ── planned ↔ actual overlay ────────────────────────────────────────── */
type PlannedSession = {
  id: number
  sport: SportType
  title: string
  durationMin: number | null
  status: 'done' | 'missed' | 'upcoming'
  externalId: string | null
}
type PlannedCell = { sports: SportType[]; total: number; done: number; missed: number; upcoming: number }

function planTypeToSport(t: ApiPlanSession['type']): SportType {
  if (t === 'swim' || t === 'bike' || t === 'run' || t === 'strength') return t
  if (t === 'brick') return 'run'
  return 'other'
}

const plannedData = computed(() => {
  const byCell: Record<string, PlannedCell> = {}
  const bySessions: Record<string, PlannedSession[]> = {}
  const p = plan.value
  if (!p) return { byCell, bySessions }
  for (const s of p.sessions) {
    if (s.type === 'rest') continue
    const key = sessionLogKey(s.sessionKey, s.weekNumber)
    const log = p.logs[key]
    const match = p.reconciliation[key]
    const done =
      log?.status === 'completed' ||
      match?.status === 'matched_auto' ||
      match?.status === 'manual_locked'
    const status: PlannedSession['status'] = done ? 'done' : s.scheduledDate < today ? 'missed' : 'upcoming'
    const sport = planTypeToSport(s.type)
    const externalId = done ? (match?.primary?.externalId ?? null) : null
    ;(bySessions[s.scheduledDate] ??= []).push({
      id: s.id,
      sport,
      title: s.title,
      durationMin: s.durationMin,
      status,
      externalId,
    })
    const cell = (byCell[s.scheduledDate] ??= { sports: [], total: 0, done: 0, missed: 0, upcoming: 0 })
    if (!cell.sports.includes(sport)) cell.sports.push(sport)
    cell.total++
    cell[status]++
  }
  return { byCell, bySessions }
})
const plannedByDate = computed(() => plannedData.value.byCell)
const plannedSessionsByDate = computed(() => plannedData.value.bySessions)
const plannedForSelected = computed(() => plannedData.value.bySessions[selectedDate.value] ?? [])

/** Hop to another week from the week card; pull the month view along if needed. */
function selectWeekDay(d: string) {
  selectedDate.value = d
  const anchor = `${d.slice(0, 7)}-01`
  if (anchor !== monthAnchor.value) monthAnchor.value = anchor
}

const selectedActivities = computed(() =>
  activities.value
    .filter((a) => a.date === selectedDate.value)
    .sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? '')),
)

// Month totals for the current anchor month only
const monthTotals = computed(() => {
  const [y, m] = monthAnchor.value.split('-').map(Number)
  const monthRows = activities.value.filter((a) => {
    const [ay, am] = (a.date ?? '').split('-').map(Number)
    return ay === y && am === m
  })

  const bySport: Partial<Record<SportType, { duration: number; distance: number; count: number }>> = {}
  let totalDuration = 0
  let totalDistance = 0
  let totalLoad = 0

  for (const a of monthRows) {
    totalDuration += a.durationSec ?? 0
    totalDistance += a.distanceM ?? 0
    totalLoad += a.trainingLoad ?? 0
    const entry = bySport[a.sport] ?? { duration: 0, distance: 0, count: 0 }
    entry.duration += a.durationSec ?? 0
    entry.distance += a.distanceM ?? 0
    entry.count++
    bySport[a.sport] = entry
  }

  return {
    sessions: monthRows.length,
    duration: totalDuration,
    distance: totalDistance,
    load: totalLoad,
    bySport,
  }
})

const SPORT_ORDER: SportType[] = ['swim', 'bike', 'run', 'strength', 'ski', 'basketball', 'climbing', 'other']
const sportRows = computed(() => {
  const maxDuration = Math.max(
    1,
    ...SPORT_ORDER.map((s) => monthTotals.value.bySport[s]?.duration ?? 0),
  )
  return SPORT_ORDER
    .filter((s) => monthTotals.value.bySport[s]?.duration ?? 0 > 0)
    .map((s) => ({
      sport: s,
      ...(monthTotals.value.bySport[s]!),
      pct: (monthTotals.value.bySport[s]?.duration ?? 0) / maxDuration,
    }))
    .sort((a, b) => b.duration - a.duration)
})
</script>

<template>
  <!-- Page chrome -->
  <div class="pt-3 pb-2 flex items-center justify-between">
    <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">TriPlan / Calendar</div>
    <div class="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-mono">
      <template v-if="syncStatus?.connected">
        <span class="w-1.5 h-1.5 rounded-full bg-positive" />
        <span class="text-mute-2">Synced</span>
      </template>
      <template v-else>
        <span class="w-1.5 h-1.5 rounded-full bg-mute-2" />
        <span class="text-mute-2">Not connected</span>
      </template>
    </div>
  </div>

  <!-- Connect CTA -->
  <div v-if="!syncStatus?.connected" class="bg-card rounded-card border border-line p-6 mb-4 mt-2">
    <div class="text-[11px] font-mono uppercase tracking-mono text-accent font-bold mb-3">Connect intervals.icu</div>
    <div class="font-display font-extrabold text-[28px] md:text-[34px] leading-[0.95] tracking-tight mb-3">
      Pull in your<br />training history.
    </div>
    <p class="text-[13px] text-mute leading-relaxed mb-5">
      Connect your intervals.icu athlete to mirror activities, wellness, and training load here.
    </p>
    <NuxtLink
      to="/settings/sync"
      class="inline-flex items-center gap-2 px-5 py-3 rounded-card-tight bg-ink text-bg text-[13px] font-medium hover:bg-ink-2 transition-colors"
    >
      Connect now
      <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path d="m9 18 6-6-6-6" />
      </svg>
    </NuxtLink>
  </div>

  <p v-if="error" class="bg-card rounded-card-tight border border-warn/30 px-4 py-3 mb-3 mt-2 text-[12.5px] font-mono text-warn">
    {{ error }}
  </p>

  <!-- Main layout -->
  <div class="mt-3 grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-4">
    <!-- Left: calendar + month stats -->
    <div class="space-y-4">
      <CalendarMonthGrid
        :month-anchor="monthAnchor"
        :activities="activities"
        :selected-date="selectedDate"
        :planned="plannedByDate"
        @select="(d) => (selectedDate = d)"
        @change-month="(m) => (monthAnchor = m)"
      />

      <!-- Selected week: per-discipline progress -->
      <CalendarWeekFocus
        :activities="activities"
        :selected-date="selectedDate"
        :planned="plannedSessionsByDate"
        @select="(d) => selectWeekDay(d)"
      />

      <!-- Month highlights — standout sessions -->
      <CalendarMonthHighlights :activities="activities" :month-anchor="monthAnchor" />

      <!-- Triathlon balance + weekly rhythm side by side on desktop -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <CalendarTriBalance :activities="activities" :month-anchor="monthAnchor" />
        <CalendarWeekRhythm :activities="activities" />
      </div>

      <!-- Month overview: triathlon-focused -->
      <div v-if="monthTotals.sessions > 0" class="bg-card rounded-card border border-line p-5">
        <!-- Header -->
        <div class="flex items-start justify-between mb-5">
          <div>
            <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Month overview</div>
            <div class="font-display font-extrabold text-[22px] leading-none tracking-tight">
              {{ monthTotals.sessions }} sessions
            </div>
          </div>
          <div class="text-right">
            <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Total TSS</div>
            <div class="font-display font-extrabold text-[22px] leading-none tracking-tight">
              {{ Math.round(monthTotals.load) }}
            </div>
          </div>
        </div>

        <!-- Global totals -->
        <div class="grid grid-cols-2 gap-3 mb-5">
          <div class="bg-bg rounded-card-tight p-4">
            <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1.5">Total time</div>
            <div class="font-display font-bold text-[22px] leading-none">{{ formatDuration(monthTotals.duration) }}</div>
          </div>
          <div class="bg-bg rounded-card-tight p-4">
            <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1.5">Distance</div>
            <div class="font-display font-bold text-[22px] leading-none">{{ formatDistance(monthTotals.distance) }}</div>
          </div>
        </div>

        <!-- Sport breakdown bars (triathlon focus: swim/bike/run) -->
        <div class="space-y-3">
          <div v-for="row in sportRows" :key="row.sport">
            <div class="flex items-center gap-3 mb-1.5">
              <!-- Sport icon -->
              <div
                class="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                :style="{ background: sportTint(row.sport, 0.08) }"
              >
                <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" :style="{ stroke: sportColor(row.sport) }">
                  <path :d="sportIcon(row.sport)" />
                </svg>
              </div>
              <div class="flex-1">
                <div class="flex items-center justify-between text-[11px] font-mono mb-1">
                  <span class="capitalize font-medium" :style="{ color: sportColor(row.sport) }">{{ row.sport }}</span>
                  <div class="flex items-center gap-3 text-mute-2">
                    <span>{{ row.count }} session{{ row.count !== 1 ? 's' : '' }}</span>
                    <span class="font-medium text-ink-2">{{ formatDuration(row.duration) }}</span>
                  </div>
                </div>
                <div class="h-2 rounded-full bg-bg overflow-hidden">
                  <div
                    class="h-full rounded-full transition-all duration-700"
                    :style="{ width: `${row.pct * 100}%`, background: sportColor(row.sport) }"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Right: day panel -->
    <div class="xl:sticky xl:top-4 xl:self-start">
      <CalendarDayPanel :date="selectedDate" :activities="selectedActivities" :planned="plannedForSelected" />
    </div>
  </div>
</template>
