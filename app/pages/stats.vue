<script setup lang="ts">
/**
 * Stats — the marquee performance page. Combines:
 *   - Hero form summary (latest CTL, ATL, TSB) with state interpretation +
 *     a dual-axis form curve with a synchronized hover crosshair
 *   - Training-status diagnosis (ramp / ACWR / monotony / headline)
 *   - Plan adherence (planned vs actual hours)
 *   - Training volume (distance / time, with comparison)
 *   - Per-race progress with projected fitness at race day
 *   - Sport balance + consistency/streaks
 *   - Recovery markers + per-sport summary
 */
import type { SportType } from '~~/shared/types/activity'
import { SPORT_LABELS } from '~~/shared/types/activity'
import { formatDistance, formatDuration } from '~/composables/useFormat'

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

type AcwrZone = 'detraining' | 'optimal' | 'caution' | 'high_risk' | 'unknown'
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
const range = ref<84 | 28 | 180>(84)
const data = ref<Summary | null>(null)
const progress = ref<Progress | null>(null)
const loading = ref(false)
/** Summary (form, totals, heatmap) failed — the page can't render its core. */
const error = ref<string | null>(null)
/** Progress (status band, adherence, races, balance, recovery) failed. */
const progressError = ref<string | null>(null)

const SPORT_BG: Record<SportType, string> = {
  swim: 'bg-sport-swim',
  bike: 'bg-sport-bike',
  run: 'bg-sport-run',
  strength: 'bg-sport-strength',
  ski: 'bg-sport-other',
  basketball: 'bg-sport-other',
  climbing: 'bg-sport-other',
  other: 'bg-sport-other',
}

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
    if (prog.status === 'fulfilled') progress.value = prog.value
    else progressError.value = errMsg(prog.reason, 'Failed to load training status.')
  } finally {
    loading.value = false
  }
}
await load()
watch(range, () => load())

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
  if (tsb < -25) return { label: 'High strain', tone: 'warn' as const, hint: "You're digging deep — prioritize recovery this week." }
  if (tsb < -10) return { label: 'Building', tone: 'ink' as const, hint: 'Productive overload — keep an eye on sleep and HRV.' }
  if (tsb < 5) return { label: 'Neutral', tone: 'mute' as const, hint: 'Solid balance between fatigue and fitness.' }
  if (tsb < 20) return { label: 'Fresh', tone: 'positive' as const, hint: 'Primed — a good moment to push or race.' }
  return { label: 'Detrained', tone: 'warn' as const, hint: "You've been resting — fitness may be slipping." }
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

const upcomingRaces = computed(() => (progress.value?.raceProgress ?? []).filter((r) => r.daysOut >= 0))
const hasData = computed(() => totalsSorted.value.length > 0)
</script>

<template>
  <div class="pt-3 pb-2 text-[11px] font-mono uppercase tracking-mono flex items-center justify-between text-mute-2">
    <span>TriPlan / Stats</span>
    <span v-if="loading" class="flex items-center gap-1.5">
      <span class="w-1.5 h-1.5 rounded-full pulse bg-accent" />
      Loading
    </span>
  </div>

  <header class="pt-3 pb-4 flex items-end justify-between gap-3">
    <div>
      <UiMonoLabel class="mb-1.5">Performance</UiMonoLabel>
      <h1 class="font-display font-extrabold text-[32px] md:text-[44px] leading-[0.92] tracking-tight">
        Your training story.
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
    <span>Training status, adherence, race progress and recovery couldn't load: {{ progressError }}</span>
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
      <div class="flex items-start justify-between mb-6 gap-4 flex-wrap">
        <div class="min-w-0">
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
        </div>
        <div class="grid grid-cols-2 gap-2 min-w-[200px]">
          <div class="card-tight p-3 bg-bg/60">
            <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Fitness</div>
            <div class="font-display font-bold text-[24px] leading-none tnum">{{ latestForm?.ctl?.toFixed(1) ?? '—' }}</div>
            <div class="text-[11px] font-mono text-mute-2 mt-1">CTL · 42d</div>
          </div>
          <div class="card-tight p-3 bg-bg/60">
            <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Fatigue</div>
            <div class="font-display font-bold text-[24px] leading-none text-accent tnum">{{ latestForm?.atl?.toFixed(1) ?? '—' }}</div>
            <div class="text-[11px] font-mono text-mute-2 mt-1">ATL · 7d</div>
          </div>
        </div>
      </div>

      <StatsFormChart :form="data?.form ?? []" />
    </UiCard>

    <!-- Training-status diagnosis -->
    <StatsTrainingStatusBand v-if="!progressError" :status="progress?.trainingStatus ?? null" />

    <!-- Plan adherence -->
    <StatsPlanAdherence v-if="(progress?.weeklyAdherence ?? []).length > 0" :weeks="progress!.weeklyAdherence" />

    <!-- Training volume -->
    <StatsWeeklyProgress />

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

    <!-- Durability: decoupling, kJ fade, long-session table (loads lazily) -->
    <DurabilitySection />

    <!-- Sport balance + consistency -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <StatsSportBalance v-if="!progressError" :balance="progress?.sportBalance ?? []" />
      <UiCard v-else padding="p-5">
        <UiMonoLabel class="mb-2">Sport balance</UiMonoLabel>
        <p class="text-[12.5px] text-warn font-mono">Unavailable — {{ progressError }}</p>
      </UiCard>
      <StatsConsistency :cells="data?.heatmap ?? []" />
    </div>

    <!-- Recovery markers -->
    <UiCard padding="p-5">
      <div class="flex items-end justify-between mb-3 gap-3 flex-wrap">
        <UiMonoLabel>Recovery markers</UiMonoLabel>
        <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Latest · 7d vs baseline · 14d trend</span>
      </div>
      <p v-if="progressError" class="text-[12.5px] text-warn font-mono py-6 text-center">Recovery markers unavailable — {{ progressError }}</p>
      <StatsReadinessTrend v-else :rows="progress?.readinessTrend ?? []" />
    </UiCard>

    <!-- Per-sport summary -->
    <section>
      <div class="flex items-end justify-between mb-3 gap-3 flex-wrap">
        <UiMonoLabel>By sport · this window</UiMonoLabel>
        <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 tnum">
          {{ grandTotal.sessions }} sessions · {{ formatDuration(grandTotal.hours * 3600) }} · {{ formatDistance(grandTotal.distance) }}
        </span>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div v-for="t in totalsSorted" :key="t.sport" class="card-tight p-5">
          <div class="flex items-center justify-between mb-3">
            <div class="flex items-center gap-2">
              <span class="w-2 h-2 rounded-full" :class="SPORT_BG[t.sport]" />
              <span class="text-[11px] font-mono uppercase tracking-mono text-mute">{{ SPORT_LABELS[t.sport] }}</span>
            </div>
            <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ t.sessions }} sessions</span>
          </div>
          <div class="grid grid-cols-3 gap-3">
            <div>
              <div class="font-display font-bold text-[22px] leading-none">{{ formatDuration(t.hours * 3600) }}</div>
              <div class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1">Time</div>
            </div>
            <div>
              <div class="font-display font-bold text-[22px] leading-none">{{ t.distanceKm > 0 ? formatDistance(t.distanceKm * 1000) : '—' }}</div>
              <div class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1">Distance</div>
            </div>
            <div>
              <div class="font-display font-bold text-[22px] leading-none">
                {{ t.avgHr ?? '—' }}<span v-if="t.avgHr" class="text-[11px] font-mono text-mute ml-1">bpm</span>
              </div>
              <div class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1">Avg HR</div>
            </div>
          </div>
          <div class="mt-3 pt-3 border-t border-line/60 flex items-center justify-between text-[11px] font-mono">
            <span class="text-mute">Training load</span>
            <span class="text-ink-2 font-medium tnum">{{ Math.round(t.trainingLoad) }}</span>
          </div>
        </div>
      </div>
    </section>
  </div>

  <!-- Empty state -->
  <UiCard v-else-if="!loading" class="mt-2" padding="p-8">
    <div class="text-center">
      <UiChipLabel tone="mute" class="mb-3">No data yet</UiChipLabel>
      <h2 class="font-display font-bold text-[20px] mb-2">Nothing to chart.</h2>
      <p class="text-[13px] text-mute leading-relaxed max-w-sm mx-auto mb-4">
        Connect intervals.icu in settings and run a sync — your stats appear here within seconds.
      </p>
      <NuxtLink to="/settings/sync" class="inline-block px-5 py-3 rounded-card-tight bg-ink text-bg text-sm font-medium">
        Connect intervals.icu →
      </NuxtLink>
    </div>
  </UiCard>
</template>
