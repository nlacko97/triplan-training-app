<script setup lang="ts">
/**
 * Fitness: how fit am I, how hard am I training, and am I on track.
 *   - Form hero (CTL / ATL / TSB) with the form curve
 *   - Training volume chart
 *   - Load gauge (is this week right for me?) next to consistency
 *   - Race progress, a compact per-sport table, and durability tucked away
 * Recovery lives on Health, sport balance on Calendar.
 */
import type { SportType } from '~~/shared/types/activity'
import { SPORT_LABELS } from '~~/shared/types/activity'
import { formatDistance, formatDuration } from '~/composables/useFormat'
import type { AnnotationsResponse } from '~~/shared/progress'
import { formZone } from '~/utils/formZones'
import type { RatioZone } from '~~/shared/loadRatio'

definePageMeta({ middleware: 'auth' })

type WeekRow = {
  weekStart: string
  swim: number
  bike: number
  run: number
  strength: number
  other: number
  total: number
}
type FormPoint = { date: string; atl: number | null; ctl: number | null; tsb: number | null; load: number; projected?: boolean }
type HeatCell = { date: string; sport: SportType | null; load: number; count: number }
type SportTotals = {
  sport: SportType
  sessions: number
  hours: number
  distanceKm: number
  avgHr: number | null
  trainingLoad: number
}

type Summary = {
  rangeDays: number
  from: string
  to: string
  totals: SportTotals[]
  weeks: WeekRow[]
  form: FormPoint[]
  heatmap: HeatCell[]
}

type RaceProgress = {
  raceId: number
  raceName: string
  raceDate: string
  priority: 'A' | 'B' | 'C'
  daysOut: number
  weeksOut: number
  currentCtl: number | null
  projectedCtl: number | null
  peakCtlSoFar: number | null
  fitnessTrend: 'rising' | 'flat' | 'declining' | 'unknown'
  trajectory: Array<{ date: string; ctl: number; atl: number; tsb: number; isProjection: boolean }>
}

type ReadinessSignal = {
  date: string
  hrv: number | null
  restingHr: number | null
  sleepHours: number | null
  sleepScore: number | null
}

type AcwrZone = RatioZone
type TrainingStatus = {
  ctlNow: number | null
  ctl4wkAgo: number | null
  rampPerWeek: number | null
  acute7: number | null
  chronicWeekly: number | null
  acwr: number | null
  acwrZone: AcwrZone
  monotony: number | null
  strain: number | null
  fitnessTrend: 'rising' | 'flat' | 'declining' | 'unknown'
  tsbNow: number | null
  headline: string
}
type Adherence = {
  weekNumber: number
  weekStart: string
  phase: string
  plannedHours: number
  actualHours: number
  adherencePct: number | null
  status: 'on_target' | 'over' | 'under' | 'missed' | 'unscored'
}
type SportShare = {
  sport: 'swim' | 'bike' | 'run' | 'strength' | 'other'
  hoursLast8Weeks: number
  loadLast8Weeks: number
  sharePct: number
}

type Progress = {
  todayIso: string
  raceProgress: RaceProgress[]
  weeklyAdherence: Adherence[]
  sportBalance: SportShare[]
  readinessTrend: ReadinessSignal[]
  formNow: { ctl: number | null; atl: number | null; tsb: number | null }
  trainingStatus: TrainingStatus
}

const api = useApi()
// Cached across navigation: coming back shows the last charts at once while they refresh.
const range = usePageCache<84 | 28 | 180>('fitness:range', () => 84)
const data = usePageCache<Summary | null>('fitness:data', () => null)
const progress = usePageCache<Progress | null>('fitness:progress', () => null)
/** Races, tests, threshold changes, illness and phases drawn on the form chart (owner-only). */
const annotations = usePageCache<AnnotationsResponse | null>('fitness:annotations', () => null)
const loading = ref(false)
/** Summary (form, totals, heatmap) failed — the page can't render its core. */
const error = ref<string | null>(null)
/** Progress (status band, adherence, races, balance, recovery) failed. */
const progressError = ref<string | null>(null)


const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)

async function load() {
  loading.value = true
  error.value = null
  progressError.value = null
  try {
    // Settle independently: a failing progress call shouldn't blank the form
    // chart, and vice versa.
    const [summary, prog] = await Promise.allSettled([
      api<Summary>('/api/stats/summary', { query: { days: range.value } }),
      api<Progress>('/api/stats/progress'),
    ])
    if (summary.status === 'fulfilled') data.value = summary.value
    else error.value = errMsg(summary.reason, 'Failed to load stats.')
    if (data.value) {
      // Annotations are a nice-to-have: a failure leaves the chart without them.
      api<AnnotationsResponse>('/api/progress/annotations', { query: { from: data.value.from, to: data.value.to } })
        .then((a) => (annotations.value = a))
        .catch(() => (annotations.value = null))
    }
    if (prog.status === 'fulfilled') progress.value = prog.value
    else progressError.value = errMsg(prog.reason, 'Failed to load training status.')
  } finally {
    loading.value = false
  }
}
// Never awaited: the page shows at once (skeleton or cached data) and fills in.
load()
watch(range, () => load())

/** Which chart the hero tiles show; kept in the URL (?view=fatigue) so a reload or a shared link lands on it. */
type FitView = 'fitness' | 'fatigue' | 'form'
/** Left-to-right order of the tabs (arrow keys follow it). */
const VIEWS: FitView[] = ['form', 'fitness', 'fatigue']
const route = useRoute()
const router = useRouter()
const view = computed<FitView>(() => {
  const v = Array.isArray(route.query.view) ? route.query.view[0] : route.query.view
  return (VIEWS as string[]).includes(v ?? '') ? (v as FitView) : 'fitness'
})
function setView(v: FitView) {
  const query = { ...route.query }
  if (v === 'fitness') delete query.view
  else query.view = v
  router.replace({ query })
}
function onTabKey(e: KeyboardEvent) {
  const i = VIEWS.indexOf(view.value)
  let next: number | null = null
  if (e.key === 'ArrowRight') next = (i + 1) % VIEWS.length
  else if (e.key === 'ArrowLeft') next = (i + VIEWS.length - 1) % VIEWS.length
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = VIEWS.length - 1
  if (next === null) return
  e.preventDefault()
  setView(VIEWS[next]!)
  nextTick(() => document.getElementById(`fit-tab-${VIEWS[next!]}`)?.focus())
}

const latestForm = computed(() => {
  if (!data.value) return null
  const f = data.value.form
  for (let i = f.length - 1; i >= 0; i--) {
    if (f[i]!.ctl !== null || f[i]!.atl !== null) return f[i]!
  }
  return null
})

const formState = computed(() => {
  const tsb = latestForm.value?.tsb
  if (tsb === null || tsb === undefined) return { label: 'Unknown', tone: 'mute' as const, hint: 'Sync some activities to see your form.' }
  switch (formZone(tsb)) {
    case 'overreaching':
      return { label: 'Overreaching', tone: 'warn' as const, hint: "You're digging deep: prioritize recovery this week." }
    case 'productive':
      return { label: 'Productive', tone: 'ink' as const, hint: 'The overload that builds fitness. Keep an eye on sleep and HRV.' }
    case 'neutral':
      return { label: 'Neutral', tone: 'mute' as const, hint: 'Solid balance between fatigue and fitness.' }
    case 'fresh':
      return { label: 'Fresh', tone: 'positive' as const, hint: 'Fresh legs: a good moment to push or race.' }
    default:
      return { label: 'Detraining', tone: 'warn' as const, hint: "You've been resting: fitness is slipping." }
  }
})

const totalsSorted = computed(() =>
  (data.value?.totals ?? [])
    .filter((t) => t.sessions > 0)
    .sort((a, b) => b.trainingLoad - a.trainingLoad),
)

const grandTotal = computed(() => {
  if (!data.value) return { sessions: 0, hours: 0, distance: 0 }
  return data.value.totals.reduce(
    (acc, t) => ({
      sessions: acc.sessions + t.sessions,
      hours: acc.hours + t.hours,
      distance: acc.distance + t.distanceKm * 1000,
    }),
    { sessions: 0, hours: 0, distance: 0 },
  )
})

const maxLoad = computed(() => Math.max(1, ...totalsSorted.value.map((t) => t.trainingLoad)))
const showDurability = ref(false)

const upcomingRaces = computed(() => (progress.value?.raceProgress ?? []).filter((r) => r.daysOut >= 0))
const hasData = computed(() => totalsSorted.value.length > 0)
</script>

<template>
  <div class="pt-3 pb-2 text-[11px] font-mono uppercase tracking-mono flex items-center justify-between text-mute-2">
    <span>TriPlan / Fitness</span>
    <span v-if="loading" class="flex items-center gap-1.5">
      <span class="w-1.5 h-1.5 rounded-full pulse bg-accent" />
      Loading
    </span>
  </div>

  <header class="pt-3 pb-4 flex items-end justify-between gap-3">
    <div>
      <UiMonoLabel class="mb-1.5">Performance</UiMonoLabel>
      <h1 class="font-display font-extrabold text-[32px] md:text-[44px] leading-[0.92] tracking-tight">
        Fitness
      </h1>
    </div>
    <div class="card-tight inline-flex p-0.5 shadow-soft">
      <button
        v-for="opt in [28, 84, 180] as const"
        :key="opt"
        type="button"
        class="px-3 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
        :class="range === opt ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
        @click="range = opt"
      >
        {{ opt === 28 ? '4w' : opt === 84 ? '12w' : '26w' }}
      </button>
    </div>
  </header>

  <div
    v-if="progressError && hasData"
    class="card-tight px-4 py-3 mb-3 text-[12.5px] font-mono text-warn flex items-start justify-between gap-3"
    role="alert"
  >
    <span>Training load and race progress couldn't load: {{ progressError }}</span>
    <button type="button" class="shrink-0 underline hover:text-ink" :disabled="loading" @click="load">Retry</button>
  </div>

  <!-- Error state: the core summary failed — say so instead of "no data yet" -->
  <UiCard v-if="error" class="mt-2" padding="p-8">
    <div class="text-center">
      <UiChipLabel tone="warn" dot class="mb-3">Couldn't load stats</UiChipLabel>
      <h2 class="font-display font-bold text-[20px] mb-2">Something went wrong.</h2>
      <p class="text-[13px] text-mute leading-relaxed max-w-sm mx-auto mb-4 font-mono">{{ error }}</p>
      <button
        type="button"
        class="inline-block px-5 py-3 rounded-card-tight bg-ink text-bg text-sm font-medium"
        :disabled="loading"
        @click="load"
      >
        Try again
      </button>
    </div>
  </UiCard>

  <div v-else-if="hasData" class="stagger space-y-4">
    <!-- Hero form card -->
    <UiCard class="card-raised" padding="p-5 md:p-7">
      <!-- The three numbers are the chart tabs: tap one to see its chart -->
      <div
        class="flex items-stretch justify-between mb-5 gap-4 flex-wrap"
        role="tablist"
        aria-label="Chart view"
        @keydown="onTabKey"
      >
        <button
          id="fit-tab-form"
          type="button"
          role="tab"
          :aria-selected="view === 'form'"
          aria-controls="fit-panel"
          :tabindex="view === 'form' ? 0 : -1"
          class="min-w-0 text-left rounded-card-tight p-3 -m-3 transition-colors border"
          :class="view === 'form' ? 'bg-bg/70 border-ink' : 'border-transparent hover:bg-bg/50'"
          @click="setView('form')"
        >
          <UiMonoLabel class="mb-2">Form · today</UiMonoLabel>
          <div class="flex items-baseline gap-3 flex-wrap">
            <div
              class="font-display-x font-extrabold text-[56px] md:text-[76px] leading-none tracking-tight"
              :class="{
                'text-warn': formState.tone === 'warn',
                'text-positive': formState.tone === 'positive',
              }"
            >
              {{ latestForm?.tsb !== null && latestForm?.tsb !== undefined ? (latestForm.tsb > 0 ? '+' : '') + latestForm.tsb.toFixed(1) : '—' }}
            </div>
            <UiChipLabel :tone="formState.tone" dot>{{ formState.label }}</UiChipLabel>
          </div>
          <p class="text-[13px] text-mute leading-relaxed mt-3 max-w-md">{{ formState.hint }}</p>
        </button>
        <div class="grid grid-cols-2 gap-2 min-w-[200px] w-full sm:w-auto">
          <button
            id="fit-tab-fitness"
            type="button"
            role="tab"
            :aria-selected="view === 'fitness'"
            aria-controls="fit-panel"
            :tabindex="view === 'fitness' ? 0 : -1"
            class="card-tight p-3 text-left transition-colors border"
            :class="view === 'fitness' ? 'bg-bg/70 border-ink' : 'bg-bg/30 hover:bg-bg/60'"
            @click="setView('fitness')"
          >
            <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Fitness</div>
            <div class="font-display font-bold text-[24px] leading-none tnum">{{ latestForm?.ctl?.toFixed(1) ?? '—' }}</div>
            <div class="text-[11px] font-mono text-mute-2 mt-1">CTL · 42d</div>
          </button>
          <button
            id="fit-tab-fatigue"
            type="button"
            role="tab"
            :aria-selected="view === 'fatigue'"
            aria-controls="fit-panel"
            :tabindex="view === 'fatigue' ? 0 : -1"
            class="card-tight p-3 text-left transition-colors border"
            :class="view === 'fatigue' ? 'bg-bg/70 border-ink' : 'bg-bg/30 hover:bg-bg/60'"
            @click="setView('fatigue')"
          >
            <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Fatigue</div>
            <div class="font-display font-bold text-[24px] leading-none text-accent tnum">{{ latestForm?.atl?.toFixed(1) ?? '—' }}</div>
            <div class="text-[11px] font-mono text-mute-2 mt-1">ATL · 7d</div>
          </button>
        </div>
      </div>

      <div id="fit-panel" role="tabpanel" :aria-labelledby="`fit-tab-${view}`" tabindex="0" class="outline-none focus-visible:ring-2 ring-ink/30 rounded-card-tight">
        <StatsFormChart :form="data?.form ?? []" :annotations="annotations" :view="view" />
      </div>
    </UiCard>

    <!-- Training volume -->
    <StatsWeeklyProgress />

    <!-- Is my load right? + consistency -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <StatsLoadGauge v-if="!progressError" :status="progress?.trainingStatus ?? null" :form="data?.form ?? []" :annotations="annotations" />
      <UiCard v-else padding="p-5">
        <UiMonoLabel class="mb-2"><MetricTerm k="tss">Training load</MetricTerm></UiMonoLabel>
        <p class="text-[12.5px] text-warn font-mono">Unavailable: {{ progressError }}</p>
      </UiCard>
      <StatsConsistency :range="range" />
    </div>

    <!-- Race progress -->
    <section v-if="upcomingRaces.length > 0">
      <div class="flex items-end justify-between mb-3">
        <UiMonoLabel>Race progress</UiMonoLabel>
        <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Projected fitness on race day</span>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <StatsRaceProgressCard v-for="rp in upcomingRaces" :key="rp.raceId" :progress="rp" />
      </div>
    </section>

    <!-- Per-sport summary: one compact table -->
    <UiCard padding="p-5 md:p-6">
      <div class="flex items-end justify-between mb-4 gap-3 flex-wrap">
        <UiMonoLabel>By sport · this window</UiMonoLabel>
        <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 tnum">
          {{ grandTotal.sessions }} sessions · {{ formatDuration(grandTotal.hours * 3600) }}
        </span>
      </div>
      <ul class="divide-y divide-line/60">
        <li v-for="t in totalsSorted" :key="t.sport" class="py-3 first:pt-0 last:pb-0">
          <div class="flex items-center gap-3">
            <span class="w-2 h-2 rounded-full shrink-0" :style="{ background: sportColor(t.sport) }" />
            <span class="text-[13px] font-semibold w-24 shrink-0">{{ SPORT_LABELS[t.sport] }}</span>
            <div class="flex-1 min-w-0 h-1.5 rounded-full bg-line overflow-hidden">
              <div class="h-full rounded-full" :style="{ width: `${(t.trainingLoad / maxLoad) * 100}%`, background: sportColor(t.sport) }" />
            </div>
            <span class="text-[12px] font-mono tnum text-ink-2 w-16 text-right">{{ formatDuration(t.hours * 3600) }}</span>
            <span class="hidden sm:block text-[12px] font-mono tnum text-mute w-20 text-right">{{ t.distanceKm > 0 ? formatDistance(t.distanceKm * 1000) : '—' }}</span>
            <span class="hidden sm:block text-[12px] font-mono tnum text-mute w-12 text-right">{{ t.sessions }}×</span>
          </div>
        </li>
      </ul>
    </UiCard>

    <!-- Durability: loads only when opened -->
    <section>
      <button
        type="button"
        class="w-full flex items-center justify-between card-tight px-5 py-4 text-left hover:border-ink transition focus-coral"
        :aria-expanded="showDurability"
        @click="showDurability = !showDurability"
      >
        <span>
          <span class="block text-[13px] font-semibold">Durability</span>
          <span class="block text-[12px] text-mute mt-0.5">How well you hold pace and power late in long sessions</span>
        </span>
        <span class="text-mute text-[18px] leading-none">{{ showDurability ? '−' : '+' }}</span>
      </button>
      <div v-if="showDurability" class="mt-3"><DurabilitySection /></div>
    </section>
  </div>

  <div v-else-if="loading" class="space-y-4" role="status" aria-label="Loading fitness">
    <UiSkeleton :tight="false" class="h-[380px] md:h-[440px]" />
    <div class="grid md:grid-cols-2 gap-4">
      <UiSkeleton class="h-[180px]" />
      <UiSkeleton class="h-[180px]" />
    </div>
  </div>

  <!-- Empty state -->
  <UiCard v-else class="mt-2" padding="p-8">
    <div class="text-center">
      <UiChipLabel tone="mute" class="mb-3">No data yet</UiChipLabel>
      <h2 class="font-display font-bold text-[20px] mb-2">Nothing to chart.</h2>
      <p class="text-[13px] text-mute leading-relaxed max-w-sm mx-auto mb-4">
        Connect intervals.icu or Garmin in settings and run a sync — your stats appear here within seconds.
      </p>
      <NuxtLink to="/settings/integrations" class="inline-block px-5 py-3 rounded-card-tight bg-ink text-bg text-sm font-medium">
        Connect a data source →
      </NuxtLink>
    </div>
  </UiCard>
</template>
