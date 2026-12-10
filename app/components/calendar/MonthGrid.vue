<script setup lang="ts">
import type { ApiActivity, SportType } from '~~/shared/types/activity'
import { isoToLocalDate, todayIso, formatDuration } from '~/composables/useFormat'
import { RACE_FLAG_ICON, type DayRace } from '~/utils/races'

type PlannedCell = {
  sports: SportType[]
  total: number
  done: number
  missed: number
  upcoming: number
}

const props = defineProps<{
  monthAnchor: string
  activities: ApiActivity[]
  selectedDate: string | null
  /** Planned plan-sessions keyed by ISO date, for the planned↔actual overlay. */
  planned?: Record<string, PlannedCell>
  /** Races keyed by ISO date: the cell turns accent with a flag and the name. */
  races?: Record<string, DayRace[]>
}>()

function racesFor(iso: string): DayRace[] {
  return props.races?.[iso] ?? []
}

function plannedFor(iso: string): PlannedCell | null {
  return props.planned?.[iso] ?? null
}
/** Sport-tinted ghost background/border for planned-but-not-yet-trained days. */
function cellBg(cell: Cell): string {
  if (racesFor(cell.iso).length) return 'var(--accent-soft)'
  if (cell.activities.length > 0 && cell.dominantSport) return sportTint(cell.dominantSport, 0.07)
  return cell.isFuture ? 'transparent' : 'rgb(var(--c-bg) / 0.4)'
}
function cellBorder(cell: Cell): string {
  if (racesFor(cell.iso).length) return '1.5px solid var(--accent)'
  if (cell.activities.length > 0 && cell.dominantSport) return `1px solid ${sportTint(cell.dominantSport, 0.19)}`
  const p = plannedFor(cell.iso)
  if (p && p.done === 0) {
    return p.missed > 0 ? '1px solid rgb(var(--c-warn) / 0.27)' : '1px dashed rgb(var(--c-mute-2) / 0.7)'
  }
  return '1px solid rgb(var(--c-line) / 0.5)'
}

const emit = defineEmits<{
  (e: 'select', date: string): void
  (e: 'change-month', anchorIso: string): void
}>()

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const anchorDate = computed(() => isoToLocalDate(props.monthAnchor))
const monthLabel = computed(() =>
  anchorDate.value.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
)
const today = todayIso()

type Cell = {
  iso: string
  day: number
  inMonth: boolean
  isToday: boolean
  isFuture: boolean
  activities: ApiActivity[]
  totalLoad: number
  maxDuration: number
  dominantSport: SportType | null
}

const byDate = computed(() => {
  const map = new Map<string, ApiActivity[]>()
  for (const a of props.activities) {
    if (!a.date) continue
    const arr = map.get(a.date) ?? []
    arr.push(a)
    map.set(a.date, arr)
  }
  for (const arr of map.values()) {
    arr.sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? ''))
  }
  return map
})

function dominantSport(acts: ApiActivity[]): SportType | null {
  if (!acts.length) return null
  // triathlon priority: swim > bike > run > strength > ski > basketball > climbing > other
  const priority: SportType[] = ['swim', 'bike', 'run', 'strength', 'ski', 'basketball', 'climbing', 'other']
  for (const p of priority) {
    if (acts.some((a) => a.sport === p)) return p
  }
  return acts[0]?.sport ?? null
}

const SPORT_PRIORITY: SportType[] = ['swim', 'bike', 'run', 'strength', 'ski', 'basketball', 'climbing', 'other']

function cellUniqueSports(cell: Cell): SportType[] {
  const seen = new Set<SportType>()
  const result: SportType[] = []
  for (const s of SPORT_PRIORITY) {
    if (cell.activities.some((a) => a.sport === s)) {
      seen.add(s)
      result.push(s)
    }
  }
  return result.slice(0, 4)
}

const grid = computed<Cell[]>(() => {
  const anchor = anchorDate.value
  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
  const dayOfWeek = (firstOfMonth.getDay() + 6) % 7
  const gridStart = new Date(firstOfMonth)
  gridStart.setDate(firstOfMonth.getDate() - dayOfWeek)

  const cells: Cell[] = []
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart)
    d.setDate(gridStart.getDate() + i)
    const iso = localIsoDate(d)
    const acts = byDate.value.get(iso) ?? []
    const totalLoad = acts.reduce((s, a) => s + (a.trainingLoad ?? 0), 0)
    const maxDuration = Math.max(0, ...acts.map((a) => a.durationSec ?? 0))
    cells.push({
      iso,
      day: d.getDate(),
      inMonth: d.getMonth() === anchor.getMonth(),
      isToday: iso === today,
      isFuture: iso > today,
      activities: acts,
      totalLoad,
      maxDuration,
      dominantSport: dominantSport(acts),
    })
  }
  return cells
})

type WeekSummary = {
  cells: Cell[]
  totalTime: number
  totalDistance: number
  totalLoad: number
  hasActivity: boolean
  sportDurations: Partial<Record<SportType, number>>
}

const weeks = computed<WeekSummary[]>(() => {
  const result: WeekSummary[] = []
  for (let w = 0; w < 6; w++) {
    const cells = grid.value.slice(w * 7, (w + 1) * 7)
    const allActs = cells.flatMap((c) => c.activities)
    const sportDurations: Partial<Record<SportType, number>> = {}
    for (const a of allActs) {
      sportDurations[a.sport] = (sportDurations[a.sport] ?? 0) + (a.durationSec ?? 0)
    }
    result.push({
      cells,
      totalTime: allActs.reduce((s, a) => s + (a.durationSec ?? 0), 0),
      totalDistance: allActs.reduce((s, a) => s + (a.distanceM ?? 0), 0),
      totalLoad: allActs.reduce((s, a) => s + (a.trainingLoad ?? 0), 0),
      hasActivity: allActs.length > 0,
      sportDurations,
    })
  }
  return result
})

// Max weekly load for relative bar scaling
const maxWeekLoad = computed(() =>
  Math.max(1, ...weeks.value.map((w) => w.totalLoad)),
)

function shiftMonth(delta: number) {
  const a = anchorDate.value
  const next = new Date(a.getFullYear(), a.getMonth() + delta, 1)
  const iso = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`
  emit('change-month', iso)
}

function gotoToday() {
  const d = new Date()
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
  emit('change-month', iso)
  emit('select', today)
}

// The legend is a reminder, not content: let it be hidden (remembered per device).
const LEGEND_KEY = 'triplan.calendar.legend'
const showLegend = ref(true)
onMounted(() => {
  try {
    const stored = localStorage.getItem(LEGEND_KEY)
    // Phones: the legend costs a screen of height; start collapsed unless asked for.
    if (stored === 'hidden' || (stored === null && window.innerWidth < 640)) showLegend.value = false
  } catch {
    // storage blocked: keep the default
  }
})
function toggleLegend() {
  showLegend.value = !showLegend.value
  try {
    localStorage.setItem(LEGEND_KEY, showLegend.value ? 'shown' : 'hidden')
  } catch {
    // ignore
  }
}

// Sport activity bar heights scaled by day's training load
const cellMaxLoad = computed(() =>
  Math.max(1, ...grid.value.map((c) => c.totalLoad)),
)
</script>

<template>
  <div class="bg-card rounded-card border border-line overflow-hidden">
    <!-- Month header -->
    <header class="flex items-center justify-between gap-3 px-4 sm:px-5 pt-4 sm:pt-5 pb-3 sm:pb-4 border-b border-line">
      <div class="min-w-0">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-0.5">Training Calendar</div>
        <h2 class="font-display font-extrabold text-[22px] sm:text-[26px] md:text-[30px] leading-none tracking-tight whitespace-nowrap">
          {{ monthLabel }}
        </h2>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          aria-label="Previous month"
          class="w-8 h-8 sm:w-9 sm:h-9 rounded-full border border-line hover:border-ink hover:bg-bg transition-colors flex items-center justify-center"
          @click="shiftMonth(-1)"
        >
          <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <button
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-full border border-line hover:border-ink transition-colors"
          @click="gotoToday"
        >
          Today
        </button>
        <button
          type="button"
          aria-label="Next month"
          class="w-8 h-8 sm:w-9 sm:h-9 rounded-full border border-line hover:border-ink hover:bg-bg transition-colors flex items-center justify-center"
          @click="shiftMonth(1)"
        >
          <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
      </div>
    </header>

    <div class="px-3 sm:px-4 pb-4">
      <!-- Weekday headers + week label (the week column needs room: sm and up only) -->
      <div class="grid grid-cols-7 sm:grid-cols-[repeat(7,minmax(0,1fr))_56px] gap-1 mt-3 sm:mt-4 mb-1.5 sm:mb-2">
        <div
          v-for="(w, i) in WEEKDAYS"
          :key="i"
          class="text-center text-[10px] sm:text-[11px] font-mono uppercase tracking-normal sm:tracking-mono py-0.5"
          :class="i >= 5 ? 'text-mute' : 'text-mute-2'"
        >
          <span class="sm:hidden">{{ w.slice(0, 1) }}</span><span class="hidden sm:inline">{{ w }}</span>
        </div>
        <div class="hidden sm:block text-center text-[11px] font-mono uppercase tracking-mono text-mute-2 opacity-60 py-0.5">
          Week
        </div>
      </div>

      <!-- Week rows -->
      <div class="space-y-1">
        <div
          v-for="(week, wi) in weeks"
          :key="wi"
          class="grid grid-cols-7 sm:grid-cols-[repeat(7,minmax(0,1fr))_56px] gap-1 items-stretch"
        >
          <!-- Day cells -->
          <button
            v-for="cell in week.cells"
            :key="cell.iso"
            type="button"
            class="group relative min-w-0 h-[56px] sm:h-auto sm:min-h-[92px] rounded-lg sm:rounded-xl text-left transition-all overflow-hidden flex flex-col focus-coral"
            :class="[
              !cell.inMonth && 'opacity-20',
              cell.activities.length > 0 ? 'md:hover:-translate-y-0.5 md:hover:shadow-sm' : '',
              cell.isToday ? 'ring-2 ring-accent' : selectedDate === cell.iso ? 'ring-2 ring-ink' : '',
            ]"
            :aria-label="racesFor(cell.iso).length ? `${cell.iso}, race: ${racesFor(cell.iso).map((r) => r.name).join(', ')}` : cell.iso"
            :aria-pressed="selectedDate === cell.iso"
            :style="{ background: cellBg(cell), border: cellBorder(cell) }"
            @click="emit('select', cell.iso)"
          >
            <!-- Day number -->
            <div class="px-1 sm:px-1.5 pt-1 sm:pt-1.5 flex items-start justify-between leading-none">
              <span
                class="text-[11px] md:text-[11px] font-mono font-medium"
                :class="[
                  cell.isToday ? 'text-accent font-bold' : '',
                  !cell.isToday && cell.isFuture ? 'text-mute-2' : '',
                  !cell.isToday && !cell.isFuture ? 'text-mute' : '',
                ]"
              >{{ cell.day }}</span>
              <!-- Race day flag -->
              <svg
                v-if="racesFor(cell.iso).length"
                viewBox="0 0 24 24"
                class="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                :style="{ color: 'var(--accent)' }"
              >
                <title>Race</title>
                <path :d="RACE_FLAG_ICON" />
              </svg>
              <!-- Structured workout marker: activity linked to a planned workout -->
              <svg
                v-if="cell.activities.some((a) => a.linkedWorkoutTitle)"
                viewBox="0 0 12 10"
                class="hidden sm:block w-3 h-2.5 shrink-0"
                fill="currentColor"
                :style="{ color: 'var(--ink)' }"
                aria-label="Structured workout"
              >
                <title>Structured workout</title>
                <rect x="0" y="6" width="2.4" height="4" rx="0.6" />
                <rect x="3.2" y="2" width="2.4" height="8" rx="0.6" />
                <rect x="6.4" y="4" width="2.4" height="6" rx="0.6" />
                <rect x="9.6" y="0" width="2.4" height="10" rx="0.6" />
              </svg>
            </div>

            <!-- Sport icons — one per unique sport -->
            <div class="flex-1 flex items-center justify-center py-0.5 min-w-0">
              <template v-if="racesFor(cell.iso).length && cell.activities.length === 0">
                <span class="px-1 text-center text-[9px] sm:text-[11px] font-mono uppercase tracking-normal sm:tracking-mono font-bold leading-tight line-clamp-2 break-words" :style="{ color: 'var(--accent)' }">
                  <span class="sm:hidden">Race</span><span class="hidden sm:inline">{{ racesFor(cell.iso)[0]!.name }}</span>
                </span>
              </template>
              <template v-else-if="cell.activities.length > 0">
                <div class="flex items-center gap-px sm:gap-0.5">
                  <svg
                    v-for="(sport, si) in cellUniqueSports(cell).slice(0, 3)"
                    :key="si"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    class="shrink-0"
                    :class="[
                      cellUniqueSports(cell).length === 1 ? 'w-5 h-5 md:w-6 md:h-6' : cellUniqueSports(cell).length === 2 ? 'w-3.5 h-3.5 sm:w-4 sm:h-4' : 'w-3.5 h-3.5 sm:w-3 sm:h-3 md:w-3.5 md:h-3.5',
                      si >= 2 ? 'hidden sm:block' : '',
                    ]"
                    :style="{ stroke: sportColor(sport) }"
                  >
                    <path :d="sportIcon(sport)" />
                  </svg>
                  <span v-if="cellUniqueSports(cell).length > 2" class="sm:hidden text-[9px] font-mono text-mute leading-none">+{{ cellUniqueSports(cell).length - 2 }}</span>
                  <span v-if="cellUniqueSports(cell).length > 3" class="hidden sm:inline text-[9px] font-mono text-mute-2 ml-px leading-none self-center">+{{ cellUniqueSports(cell).length - 3 }}</span>
                </div>
              </template>
              <!-- Planned-but-not-trained: ghost (outline) sport icons -->
              <template v-else-if="plannedFor(cell.iso)">
                <div class="flex items-center gap-px sm:gap-0.5" :class="plannedFor(cell.iso)!.missed > 0 ? 'opacity-70' : 'opacity-45'">
                  <svg
                    v-for="(sport, si) in plannedFor(cell.iso)!.sports.slice(0, 3)"
                    :key="si"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke-width="1.6"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    class="shrink-0"
                    :class="[plannedFor(cell.iso)!.sports.length === 1 ? 'w-4 h-4 md:w-5 md:h-5' : 'w-3 h-3 md:w-3.5 md:h-3.5', si >= 2 ? 'hidden sm:block' : '']"
                    :style="{ stroke: plannedFor(cell.iso)!.missed > 0 ? 'var(--warn)' : sportColor(sport) }"
                  >
                    <path :d="sportIcon(sport)" />
                  </svg>
                </div>
              </template>
              <span v-else-if="!cell.isFuture" class="text-[11px] text-mute-2/30">·</span>
            </div>
            <!-- Small load dot (replaces old pill/dot row) -->
            <div v-if="cell.activities.length > 0" class="pb-1 sm:pb-1.5 flex justify-center">
              <div
                class="rounded-full"
                :style="{
                  width: cell.activities.length === 1 ? '14px' : `${Math.min(cell.activities.length * 6, 22)}px`,
                  height: '3px',
                  borderRadius: '2px',
                  background: sportColor(cell.dominantSport ?? cell.activities[0]!.sport),
                  opacity: Math.max(0.4, cell.totalLoad / cellMaxLoad),
                }"
              />
            </div>
            <!-- Planned-only status marker: solid warn = missed, hollow = upcoming -->
            <div v-else-if="plannedFor(cell.iso) && plannedFor(cell.iso)!.done === 0" class="pb-1 sm:pb-1.5 flex justify-center">
              <div
                class="rounded-full"
                :style="plannedFor(cell.iso)!.missed > 0
                  ? { width: '14px', height: '3px', borderRadius: '2px', background: 'var(--warn)', opacity: 0.8 }
                  : { width: '14px', height: '3px', borderRadius: '2px', border: '1px solid var(--mute-2)', opacity: 0.6 }"
              />
            </div>
          </button>

          <!-- Weekly summary cell -->
          <div
            class="hidden sm:flex rounded-xl flex-col justify-center px-1.5 py-2 gap-0.5 transition-colors"
            :class="week.hasActivity ? 'border border-line/80 bg-bg/50' : 'border border-line/30 opacity-40'"
          >
            <template v-if="week.hasActivity">
              <!-- Load bar -->
              <div class="h-1.5 rounded-full bg-line mb-2 overflow-hidden">
                <div
                  class="h-full rounded-full"
                  :style="{
                    width: `${(week.totalLoad / maxWeekLoad) * 100}%`,
                    background: 'rgb(var(--c-ink) / 0.45)',
                  }"
                />
              </div>
              <!-- Sport dots for the week (all sports) -->
              <div class="flex flex-wrap gap-0.5 justify-center mb-1.5">
                <template v-for="sport in (['swim', 'bike', 'run', 'strength', 'ski', 'basketball', 'climbing', 'other'] as SportType[])" :key="sport">
                  <div
                    v-if="week.sportDurations[sport]"
                    class="w-2 h-2 rounded-full"
                    :style="{ background: sportColor(sport) }"
                    :title="sport"
                  />
                </template>
              </div>
              <!-- Time — larger, more readable -->
              <div class="text-[11px] font-mono font-semibold text-ink-2 text-center leading-tight">
                {{ formatDuration(week.totalTime) }}
              </div>
              <div v-if="week.totalLoad > 0" class="text-[11px] font-mono font-bold text-mute text-center mt-0.5">
                {{ Math.round(week.totalLoad) }}
              </div>
            </template>
            <div v-else class="text-[11px] font-mono text-mute-2 text-center">—</div>
          </div>
        </div>
      </div>

      <!-- Legend (hideable) -->
      <div class="mt-4 pt-3 border-t border-line/60">
      <button
        type="button"
        class="text-[11px] font-mono uppercase tracking-mono text-mute-2 hover:text-ink transition rounded focus-coral"
        :aria-expanded="showLegend"
        @click="toggleLegend"
      >
        {{ showLegend ? 'Hide legend' : 'Show legend' }}
      </button>
      <div v-show="showLegend" class="flex items-center gap-4 mt-2.5 flex-wrap">
        <div v-for="sport in (['swim', 'bike', 'run', 'strength', 'ski', 'basketball', 'climbing'] as SportType[])" :key="sport" class="flex items-center gap-1.5">
          <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" :style="{ stroke: sportColor(sport) }">
            <path :d="sportIcon(sport)" />
          </svg>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 capitalize">{{ sport }}</span>
        </div>
        <span v-if="races && Object.keys(races).length" class="flex items-center gap-1.5">
          <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" :style="{ color: 'var(--accent)' }" aria-hidden="true"><path :d="RACE_FLAG_ICON" /></svg>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">race</span>
        </span>
        <span v-if="planned" class="flex items-center gap-1.5">
          <span class="w-3.5 h-3.5 rounded border border-dashed border-mute-2/70 inline-block" />
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">planned</span>
        </span>
        <span class="flex items-center gap-1.5">
          <svg viewBox="0 0 12 10" class="w-3 h-2.5" fill="currentColor" :style="{ color: 'var(--ink)' }" aria-hidden="true">
            <rect x="0" y="6" width="2.4" height="4" rx="0.6" />
            <rect x="3.2" y="2" width="2.4" height="8" rx="0.6" />
            <rect x="6.4" y="4" width="2.4" height="6" rx="0.6" />
            <rect x="9.6" y="0" width="2.4" height="10" rx="0.6" />
          </svg>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">structured</span>
        </span>
        <span class="hidden sm:inline text-mute-2/50 text-[11px] font-mono ml-auto">bar = TSS · col = week</span>
      </div>
      </div>
    </div>
  </div>
</template>
