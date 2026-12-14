<script setup lang="ts">
import type { ApiActivity, SportType } from '~~/shared/types/activity'
import { sessionLogKey, type ApiPlan, type ApiPlanSession } from '~~/shared/schemas/plan'
import { todayIso } from '~/composables/useFormat'
import { raceKind } from '~~/shared/schemas/race'
import { racesByDate, toDayRaces } from '~/utils/races'

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + days)
  return localIsoDate(d)
}

definePageMeta({ middleware: 'auth' })

const api = useApi()

const today = todayIso()
const monthAnchor = ref(`${today.slice(0, 7)}-01`)
const selectedDate = ref<string>(today)

type SyncStatus = { connected: boolean; lastSync: string | null }
// Cached across navigation: coming back (or flipping to a month seen before) shows the last data at once.
const syncStatus = usePageCache<SyncStatus | null>('calendar:syncStatus', () => null)
const plan = usePageCache<ApiPlan | null>('calendar:plan', () => null)
/** Activities per fetched range (`from..to`). */
const activityCache = usePageCache<Record<string, ApiActivity[]>>('calendar:activities', () => ({}))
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
const rangeKey = (r: { from: string; to: string }) => `${r.from}..${r.to}`
const activities = ref<ApiActivity[]>(activityCache.value[rangeKey(queryRange.value)] ?? [])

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
    activityCache.value = { ...activityCache.value, [rangeKey(range)]: data.activities }
    // A slow answer for a month the athlete already left is only cached.
    if (rangeKey(queryRange.value) === rangeKey(range)) activities.value = data.activities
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

// Never awaited: the grid shows at once and fills in.
loadStatus()
loadActivities()
loadPlan()
watch(monthAnchor, () => {
  activities.value = activityCache.value[rangeKey(queryRange.value)] ?? []
  loadActivities()
})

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

// Triathlon balance only makes sense for someone training for a triathlon: judge by the
// goal races. With no races at all, fall back to what they actually did (all three sports).
type RaceLite = {
  id: number
  name: string
  raceDate: string
  distance: string
  customDistances: { swimKm?: number; bikeKm?: number; runKm?: number } | null
  location: string | null
}
const races = usePageCache<RaceLite[]>('calendar:races', () => [])
api<{ races: RaceLite[] }>('/api/races')
  .then((r) => (races.value = r.races))
  .catch(() => {
    // non-blocking
  })
const raceDays = computed(() => racesByDate(toDayRaces(races.value, plan.value?.races ?? [])))
const racesForSelected = computed(() => raceDays.value[selectedDate.value] ?? [])

const isTriathlete = computed(() => {
  const recent = races.value.filter((r) => r.raceDate >= addDaysIso(today, -120))
  if (recent.length) return recent.some((r) => raceKind(r.distance, r.customDistances) === 'triathlon')
  const has = (sport: string) => activities.value.some((a) => a.sport === sport)
  return has('swim') && has('bike') && has('run')
})
</script>

<template>
  <!-- Page chrome -->
  <div class="pt-3 pb-2 flex items-center justify-between">
    <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">TriPlan / Calendar</div>
    <div class="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-mono">
      <template v-if="loading">
        <span class="w-1.5 h-1.5 rounded-full pulse bg-accent" />
        <span class="text-mute-2">Loading</span>
      </template>
      <template v-else-if="syncStatus?.connected">
        <span class="w-1.5 h-1.5 rounded-full bg-positive" />
        <span class="text-mute-2">Synced</span>
      </template>
      <template v-else-if="syncStatus">
        <span class="w-1.5 h-1.5 rounded-full bg-mute-2" />
        <span class="text-mute-2">Not connected</span>
      </template>
    </div>
  </div>

  <!-- Connect CTA -->
  <div v-if="syncStatus && !syncStatus.connected" class="bg-card rounded-card border border-line p-6 mb-4 mt-2">
    <div class="text-[11px] font-mono uppercase tracking-mono text-accent font-bold mb-3">Connect intervals.icu</div>
    <div class="font-display font-extrabold text-[28px] md:text-[34px] leading-[0.95] tracking-tight mb-3">
      Pull in your<br />training history.
    </div>
    <p class="text-[13px] text-mute leading-relaxed mb-5">
      Connect your intervals.icu athlete to mirror activities, wellness, and training load here.
    </p>
    <NuxtLink
      to="/settings/integrations"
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
        :races="raceDays"
        @select="(d) => (selectedDate = d)"
        @change-month="(m) => (monthAnchor = m)"
      />

      <!-- Phones/tablets: the tapped day right under the grid (desktop keeps it in the side column). -->
      <div class="xl:hidden">
        <CalendarDayPanel :date="selectedDate" :activities="selectedActivities" :planned="plannedForSelected" :races="racesForSelected" />
      </div>

      <!-- Selected week: per-discipline progress -->
      <CalendarWeekFocus
        :activities="activities"
        :selected-date="selectedDate"
        :planned="plannedSessionsByDate"
        @select="(d) => selectWeekDay(d)"
      />

      <!-- Month highlights — standout sessions -->
      <CalendarMonthHighlights :activities="activities" :month-anchor="monthAnchor" />

      <!-- Sport balance (triathlon split for triathletes) + weekly rhythm side by side on desktop -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <CalendarSportBalance :activities="activities" :month-anchor="monthAnchor" :triathlon="isTriathlete" />
        <CalendarWeekRhythm :activities="activities" />
      </div>

      <CalendarMonthOverview :activities="activities" :month-anchor="monthAnchor" />
    </div>

    <!-- Right: day panel -->
    <div class="hidden xl:block xl:sticky xl:top-4 xl:self-start">
      <CalendarDayPanel :date="selectedDate" :activities="selectedActivities" :planned="plannedForSelected" :races="racesForSelected" />
    </div>
  </div>
</template>
