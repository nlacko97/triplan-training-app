<script setup lang="ts">
/**
 * Activities list — every synced workout, newest first. Sport filter is
 * server-side (GET /api/activities?sport=); paging walks backwards in time by
 * re-querying with `to = <oldest loaded date>` and de-duplicating by id (the
 * endpoint has no offset). Search filters the loaded rows client-side.
 */
import type { ApiActivity, SportType } from '~~/shared/types/activity'
import { formatDistance, formatDuration, formatPace, formatSwimPacePer100m } from '~/composables/useFormat'
import { localIsoDate, localTodayIso } from '~/utils/date'

definePageMeta({ middleware: 'auth' })

const PAGE_SIZE = 30

const api = useApi()
const route = useRoute()
const router = useRouter()

const SPORT_FILTERS: Array<{ value: SportType | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'swim', label: 'Swim' },
  { value: 'bike', label: 'Bike' },
  { value: 'run', label: 'Run' },
  { value: 'strength', label: 'Strength' },
  { value: 'other', label: 'Other' },
]

function initialSport(): SportType | 'all' {
  const q = String(route.query.sport ?? '')
  return SPORT_FILTERS.some((f) => f.value === q) ? (q as SportType) : 'all'
}

const isoQuery = (k: string) => {
  const v = String(route.query[k] ?? '')
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''
}
const sport = ref<SportType | 'all'>(initialSport())
const dateFrom = ref(isoQuery('from'))
const dateTo = ref(isoQuery('to'))

const DATE_PRESETS: Array<{ key: string; label: string; days?: number; thisYear?: boolean }> = [
  { key: 'any', label: 'Any time' },
  { key: '7', label: '7 days', days: 7 },
  { key: '30', label: '30 days', days: 30 },
  { key: '90', label: '90 days', days: 90 },
  { key: 'year', label: 'This year', thisYear: true },
]
function applyPreset(p: (typeof DATE_PRESETS)[number]) {
  const today = localTodayIso()
  dateTo.value = ''
  if (p.thisYear) dateFrom.value = `${today.slice(0, 4)}-01-01`
  else if (p.days) {
    const d = new Date(`${today}T00:00:00`)
    d.setDate(d.getDate() - (p.days - 1))
    dateFrom.value = localIsoDate(d)
  } else dateFrom.value = ''
}
/** Which preset the current dates match, for the chip highlight ('custom' otherwise). */
const activePreset = computed(() => {
  if (!dateFrom.value && !dateTo.value) return 'any'
  if (dateTo.value) return 'custom'
  const today = localTodayIso()
  for (const p of DATE_PRESETS) {
    if (p.thisYear && dateFrom.value === `${today.slice(0, 4)}-01-01`) return p.key
    if (p.days) {
      const d = new Date(`${today}T00:00:00`)
      d.setDate(d.getDate() - (p.days - 1))
      if (dateFrom.value === localIsoDate(d)) return p.key
    }
  }
  return 'custom'
})
const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
/** First page per filter, cached across navigation: coming back shows the list at once while it refreshes. */
const firstPages = usePageCache<Record<string, ApiActivity[]>>('activities:firstPages', () => ({}))
const filterKey = () => `${sport.value}|${dateFrom.value}|${dateTo.value}`
const items = ref<ApiActivity[]>(firstPages.value[filterKey()] ?? [])
const loading = ref(false)
const loadingMore = ref(false)
const exhausted = ref(false)
const error = ref<string | null>(null)

function errorMessage(e: unknown): string {
  if (typeof e === 'object' && e !== null && 'data' in e) {
    const data = (e as { data?: { statusMessage?: string } }).data
    if (data?.statusMessage) return data.statusMessage
  }
  return e instanceof Error && e.message ? e.message : 'Failed to load activities.'
}

async function fetchPage(to?: string, overlap = 0): Promise<ApiActivity[]> {
  const query: Record<string, string | number> = { limit: PAGE_SIZE + overlap }
  if (sport.value !== 'all') query.sport = sport.value
  // Paging walks back from the oldest loaded day, but never past the chosen end date.
  const end = to && dateTo.value && to > dateTo.value ? dateTo.value : (to ?? dateTo.value)
  if (end) query.to = end
  if (dateFrom.value) query.from = dateFrom.value
  const r = await api<{ activities: ApiActivity[] }>('/api/activities', { query })
  return r.activities
}

async function reload() {
  loading.value = true
  error.value = null
  exhausted.value = false
  const key = filterKey()
  items.value = firstPages.value[key] ?? []
  try {
    const rows = await fetchPage()
    firstPages.value = { ...firstPages.value, [key]: rows }
    if (key !== filterKey()) return
    items.value = rows
    exhausted.value = rows.length < PAGE_SIZE
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}

async function loadMore() {
  if (loadingMore.value || exhausted.value || items.value.length === 0) return
  loadingMore.value = true
  error.value = null
  try {
    const oldest = items.value[items.value.length - 1]!.date
    // Rows on the boundary date come back again — over-fetch by that many and dedupe.
    const overlap = items.value.filter((a) => a.date === oldest).length
    const rows = await fetchPage(oldest, overlap)
    const seen = new Set(items.value.map((a) => a.id))
    const fresh = rows.filter((a) => !seen.has(a.id))
    items.value = [...items.value, ...fresh]
    if (fresh.length === 0 || rows.length < PAGE_SIZE + overlap) exhausted.value = true
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loadingMore.value = false
  }
}

// Never awaited: the page shows at once (skeleton or cached list) and fills in.
reload()

watch(sport, (s) => {
  router.replace({ query: { ...route.query, sport: s === 'all' ? undefined : s } })
  reload()
})

watch([dateFrom, dateTo], ([f, t]) => {
  router.replace({ query: { ...route.query, from: f || undefined, to: t || undefined } })
  reload()
})

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (q) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    router.replace({ query: { ...route.query, q: q.trim() || undefined } })
  }, 300)
})

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return items.value
  return items.value.filter(
    (a) =>
      a.title.toLowerCase().includes(q) ||
      (a.description ?? '').toLowerCase().includes(q) ||
      sportLabel(a.sport).toLowerCase().includes(q),
  )
})

// Group rows by month for scannable sections.
const groups = computed(() => {
  const out: Array<{ key: string; label: string; rows: ApiActivity[] }> = []
  for (const a of filtered.value) {
    const key = a.date.slice(0, 7)
    let g = out[out.length - 1]
    if (!g || g.key !== key) {
      const d = isoToLocalDate(`${key}-01`)
      g = { key, label: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }), rows: [] }
      out.push(g)
    }
    g.rows.push(a)
  }
  return out
})

function dayLabel(iso: string): { dow: string; day: string } {
  const d = isoToLocalDate(iso)
  return {
    dow: d.toLocaleDateString('en-US', { weekday: 'short' }),
    day: String(d.getDate()),
  }
}

function keyMetric(a: ApiActivity): string | null {
  if (a.sport === 'bike' && a.avgPower) return `${Math.round(a.avgPower)} W`
  if (a.sport === 'run' && a.paceSecondsPerKm) return `${formatPace(a.paceSecondsPerKm)}/km`
  if (a.sport === 'swim' && a.avgSpeed) return `${formatSwimPacePer100m(a.avgSpeed)}/100m`
  return null
}
</script>

<template>
  <header class="pt-5 pb-5">
    <UiMonoLabel class="mb-2">Training log</UiMonoLabel>
    <h1 class="font-display font-extrabold text-[28px] md:text-[34px] leading-[1] tracking-tight">
      Activities
    </h1>
  </header>

  <!-- Controls -->
  <div class="space-y-3 mb-4">
    <div class="relative">
      <label for="activity-search" class="sr-only">Search activities</label>
      <svg
        viewBox="0 0 24 24"
        class="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-mute-2 pointer-events-none"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        id="activity-search"
        v-model="search"
        type="search"
        placeholder="Search by title or notes"
        autocomplete="off"
        class="w-full pl-10 pr-4 py-2.5 rounded-card-tight border border-line bg-card text-[13.5px] placeholder:text-mute-2 focus:border-ink focus:outline-none"
      />
    </div>
    <div role="radiogroup" aria-label="Filter by date" class="flex flex-wrap items-center gap-1.5">
      <button
        v-for="p in DATE_PRESETS"
        :key="p.key"
        type="button"
        role="radio"
        :aria-checked="activePreset === p.key"
        class="px-3 py-1.5 rounded-full border text-[11px] font-mono uppercase tracking-mono transition"
        :class="activePreset === p.key ? 'bg-ink text-bg border-ink' : 'bg-card border-line text-mute hover:border-ink hover:text-ink'"
        @click="applyPreset(p)"
      >
        {{ p.label }}
      </button>
      <span class="inline-flex items-center gap-1.5 ml-1" :class="activePreset === 'custom' ? 'text-ink' : 'text-mute'">
        <label for="date-from" class="sr-only">From date</label>
        <input
          id="date-from"
          v-model="dateFrom"
          type="date"
          :max="dateTo || undefined"
          class="rounded-full border border-line bg-card px-3 py-1 text-[11.5px] font-mono focus:border-ink focus:outline-none"
        />
        <span class="text-[11px] font-mono" aria-hidden="true">to</span>
        <label for="date-to" class="sr-only">To date</label>
        <input
          id="date-to"
          v-model="dateTo"
          type="date"
          :min="dateFrom || undefined"
          class="rounded-full border border-line bg-card px-3 py-1 text-[11.5px] font-mono focus:border-ink focus:outline-none"
        />
      </span>
    </div>
    <div role="radiogroup" aria-label="Filter by sport" class="flex flex-wrap gap-1.5">
      <button
        v-for="f in SPORT_FILTERS"
        :key="f.value"
        type="button"
        role="radio"
        :aria-checked="sport === f.value"
        class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-mono uppercase tracking-mono transition"
        :class="sport === f.value ? 'bg-ink text-bg border-ink' : 'bg-card border-line text-mute hover:border-ink hover:text-ink'"
        @click="sport = f.value"
      >
        <span
          v-if="f.value !== 'all'"
          class="w-1.5 h-1.5 rounded-full"
          :style="{ background: sportColor(f.value) }"
          aria-hidden="true"
        />
        {{ f.label }}
      </button>
    </div>
  </div>

  <div
    v-if="error"
    role="alert"
    class="card-tight px-4 py-3 mb-4 border-danger/40 bg-danger-soft flex items-center justify-between gap-3"
  >
    <span class="text-[13px] text-danger">{{ error }}</span>
    <button
      type="button"
      class="shrink-0 px-3.5 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-mono bg-ink text-bg hover:bg-ink-2 transition"
      @click="items.length ? loadMore() : reload()"
    >
      Retry
    </button>
  </div>

  <!-- Loading skeleton -->
  <div v-if="loading && items.length === 0" class="space-y-2" aria-busy="true" aria-live="polite">
    <span class="sr-only">Loading activities…</span>
    <UiSkeleton v-for="n in 6" :key="n" class="h-16" />
  </div>

  <!-- Empty states -->
  <UiCard v-else-if="!error && items.length === 0" class="text-center" padding="p-8">
    <UiMonoLabel class="mb-2">No activities</UiMonoLabel>
    <p class="text-[13px] text-mute">
      <template v-if="dateFrom || dateTo || sport !== 'all'">
        Nothing matches these filters<template v-if="sport !== 'all'"> ({{ sportLabel(sport).toLowerCase() }})</template>.
        <button
          type="button"
          class="text-ink underline underline-offset-2 hover:text-accent"
          @click="dateFrom = ''; dateTo = ''; sport = 'all'"
        >
          Clear filters
        </button>
      </template>
      <template v-else>
        Nothing synced yet.
        <NuxtLink to="/settings/integrations" class="text-ink underline underline-offset-2 hover:text-accent">
          Connect intervals.icu
        </NuxtLink>
        to pull in your history.
      </template>
    </p>
  </UiCard>

  <template v-else-if="items.length > 0">
    <p v-if="search.trim()" class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-3" aria-live="polite">
      {{ filtered.length }} match{{ filtered.length === 1 ? '' : 'es' }} in {{ items.length }} loaded
    </p>

    <section v-for="g in groups" :key="g.key" class="mb-5" :aria-labelledby="`month-${g.key}`">
      <h2 :id="`month-${g.key}`" class="text-[11px] font-mono uppercase tracking-mono text-mute mb-2 px-1">
        {{ g.label }}
      </h2>
      <ul class="space-y-2">
        <li v-for="a in g.rows" :key="a.id">
          <NuxtLink
            :to="`/activities/${a.externalId}`"
            class="card-interactive focus-coral flex items-center gap-3 px-3 py-3 md:px-4"
          >
            <div class="w-10 text-center shrink-0 leading-none">
              <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ dayLabel(a.date).dow }}</div>
              <div class="font-display font-extrabold text-[20px] mt-0.5 tnum">{{ dayLabel(a.date).day }}</div>
            </div>
            <div
              class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              :style="{ background: sportTint(a.sport, 0.1) }"
            >
              <svg
                viewBox="0 0 24 24"
                class="w-4 h-4"
                fill="none"
                stroke-width="1.9"
                stroke-linecap="round"
                stroke-linejoin="round"
                :style="{ stroke: sportColor(a.sport) }"
                aria-hidden="true"
              >
                <path :d="sportIcon(a.sport)" />
              </svg>
            </div>
            <div class="flex-1 min-w-0">
              <div class="text-[14px] font-medium truncate">{{ a.title }}</div>
              <div class="text-[11px] font-mono text-mute mt-0.5 flex flex-wrap gap-x-2 tnum">
                <span :style="{ color: sportColor(a.sport) }">{{ sportLabel(a.sport) }}</span>
                <span v-if="a.movingTimeSec ?? a.durationSec">{{ formatDuration(a.movingTimeSec ?? a.durationSec) }}</span>
                <span v-if="a.distanceM">{{ formatDistance(a.distanceM) }}</span>
                <span v-if="keyMetric(a)" class="hidden sm:inline">{{ keyMetric(a) }}</span>
                <span v-if="a.isRace" class="text-accent font-semibold">Race</span>
              </div>
            </div>
            <div v-if="a.trainingLoad" class="text-right shrink-0">
              <div class="font-display font-bold text-[16px] leading-none tnum">{{ Math.round(a.trainingLoad) }}</div>
              <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mt-1">Load</div>
            </div>
            <svg viewBox="0 0 24 24" class="w-4 h-4 text-mute-2 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </NuxtLink>
        </li>
      </ul>
    </section>

    <p v-if="filtered.length === 0" class="text-[13px] text-mute text-center py-6">
      No loaded activities match “{{ search }}”.
      <template v-if="!exhausted">Load older ones to search further.</template>
    </p>

    <div class="flex justify-center py-4">
      <button
        v-if="!exhausted"
        type="button"
        class="px-5 py-2.5 rounded-full border border-line bg-card text-[12px] font-mono uppercase tracking-mono hover:border-ink transition disabled:opacity-50"
        :disabled="loadingMore"
        @click="loadMore"
      >
        {{ loadingMore ? 'Loading…' : 'Load older' }}
      </button>
      <span v-else class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
        That's everything · {{ items.length }} activit{{ items.length === 1 ? 'y' : 'ies' }}
      </span>
    </div>
  </template>
</template>
