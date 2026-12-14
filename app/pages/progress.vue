<script setup lang="ts">
/**
 * Progress: "am I getting fitter?" One page, one shared time axis.
 *   1. Efficiency clouds (run pace / bike power at the same HR), the headline
 *   2. Small multiples per sport, each with then → now and the annotation layer
 *   3. Power and pace curves through time (season vs last season vs all time)
 *   4. Weekly intensity mix vs the plan's intended mix
 * Owner-only by construction: every endpoint reads the signed-in athlete.
 */
import type { CurvesResponse, MonthPoint, ProgressRange, ProgressResponse, SeriesPoint } from '~~/shared/progress'
import { PROGRESS_RANGES, rangeStart } from '~~/shared/progress'
import { clock, monthMid, type SmallSeries } from '~/components/progress/format'

definePageMeta({ middleware: 'auth' })
useHead({ title: 'Progress · TriPlan' })

const api = useApi()
// Cached across navigation: coming back shows the last charts at once while they refresh.
const data = usePageCache<ProgressResponse | null>('progress:data', () => null)
const error = ref<string | null>(null)
const loading = ref(false)
async function load() {
  loading.value = true
  error.value = null
  try {
    data.value = await api<ProgressResponse>('/api/progress')
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load progress.'
  } finally {
    loading.value = false
  }
}
// Never awaited: the page shows at once (skeleton or cached data) and fills in.
load()

// Curves call intervals.icu: fetch them on the client after the page shows.
const curves = usePageCache<CurvesResponse | null>('progress:curves', () => null)
const curvesError = ref(false)
onMounted(async () => {
  try {
    curves.value = await api<CurvesResponse>('/api/progress/curves')
  } catch {
    curvesError.value = true
  }
})

const RANGE_LABEL: Record<ProgressRange, string> = { '12w': '12w', '6m': '6m', '1y': '1y', all: 'All' }
const range = ref<ProgressRange>('1y')
const from = computed(() => (data.value ? rangeStart(range.value, data.value.today, data.value.firstDate) : ''))
const to = computed(() => data.value?.today ?? '')
const markers = computed(() => data.value?.annotations.markers ?? [])
const phases = computed(() => data.value?.annotations.phases ?? [])

const steps = (k: keyof ProgressResponse['thresholds']): SeriesPoint[] => (data.value?.thresholds[k] ?? []).map((s) => ({ date: s.date, value: s.value }))
const months = (ms: MonthPoint[]): SeriesPoint[] => ms.map((m) => ({ date: monthMid(m.month), value: m.value }))
const fmtPace = (v: number) => `${clock(v)}/km`
const fmtSwim = (v: number) => `${clock(v)}/100m`
const fmtW = (v: number) => `${Math.round(v)} W`

const best20: Ref<SeriesPoint[]> = computed(() => {
  const b = curves.value?.bike
  if (!b) return []
  const i = b.xs.indexOf(1200)
  if (i < 0) return []
  return b.heat.filter((h) => h.values[i] !== null).map((h) => ({ date: monthMid(h.month), value: h.values[i]! }))
})

const bikeSeries = computed<SmallSeries[]>(() => [
  { id: 'ftp', label: 'FTP (stored)', kind: 'step', points: steps('ftp'), primary: true, color: 'var(--ink)' },
  ...(best20.value.length ? [{ id: 'b20', label: 'Best 20′ that month', kind: 'line' as const, points: best20.value, color: sportColor('bike') }] : []),
])
const bikeHr = computed<SmallSeries[]>(() => [
  { id: 'phr', label: `W at ${data.value?.bike.cloud?.refHr ?? ''} bpm`, kind: 'line', points: months(data.value?.bike.powerAtHr ?? []), primary: true, color: sportColor('bike') },
])
const runSeries = computed<SmallSeries[]>(() => [{ id: 'tp', label: 'Threshold pace (stored)', kind: 'step', points: steps('runPace'), primary: true, color: 'var(--ink)' }])
const runHr = computed<SmallSeries[]>(() => [
  { id: 'pahr', label: `Pace at ${data.value?.run.cloud?.refHr ?? ''} bpm`, kind: 'line', points: months(data.value?.run.paceAtHr ?? []), primary: true, color: sportColor('run') },
])
const swimCss = computed<SmallSeries[]>(() => [{ id: 'css', label: 'CSS (stored)', kind: 'step', points: steps('css'), primary: true, color: 'var(--ink)' }])
const swimWork = computed<SmallSeries[]>(() => [{ id: 'wp', label: 'Working pace', kind: 'line', points: months(data.value?.swim.workingPace ?? []), primary: true, color: sportColor('swim') }])
const ctl = computed<SmallSeries[]>(() => [{ id: 'ctl', label: 'Fitness (CTL)', kind: 'line', points: data.value?.engine.ctl ?? [], primary: true, color: 'var(--ink)' }])
const vo2 = computed<SmallSeries[]>(() => [{ id: 'vo2', label: 'Garmin VO₂max', kind: 'step', points: data.value?.engine.vo2max ?? [], primary: true, color: 'var(--ink)' }])
const rhr = computed<SmallSeries[]>(() => [{ id: 'rhr', label: 'Resting HR (weekly)', kind: 'line', points: data.value?.engine.restingHr ?? [], primary: true, color: 'var(--ink-2)' }])

const curveSport = ref<'bike' | 'run'>('bike')
const curveSet = computed(() => (curves.value ? curves.value[curveSport.value] ?? curves.value.bike ?? curves.value.run : null))
watch(curves, (c) => {
  if (c && !c.bike && c.run) curveSport.value = 'run'
})
const hasAny = computed(() => !!data.value?.firstDate)
</script>

<template>
  <div class="pt-3 pb-2 text-[11px] font-mono uppercase tracking-mono flex items-center justify-between text-mute-2">
    <span>TriPlan / Progress</span>
    <span v-if="loading" class="flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full pulse bg-accent" />Loading</span>
  </div>

  <header class="pt-3 pb-4 flex items-end justify-between gap-3 flex-wrap">
    <div>
      <UiMonoLabel class="mb-1.5">Progress</UiMonoLabel>
      <h1 class="font-display font-extrabold text-[32px] md:text-[44px] leading-[0.92] tracking-tight">Am I getting fitter?</h1>
    </div>
    <div class="card-tight inline-flex p-0.5 shadow-soft" role="group" aria-label="Time range">
      <button
        v-for="r in PROGRESS_RANGES"
        :key="r"
        type="button"
        class="px-3 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
        :class="range === r ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
        :aria-pressed="range === r"
        @click="range = r"
      >
        {{ RANGE_LABEL[r] }}
      </button>
    </div>
  </header>

  <UiCard v-if="error" padding="p-8">
    <div class="text-center">
      <UiChipLabel tone="warn" dot class="mb-3">Couldn't load your progress</UiChipLabel>
      <p class="text-[13px] text-mute mb-4 font-mono">{{ error }}</p>
      <button type="button" class="px-4 py-2 rounded-card-tight bg-ink text-bg text-[11px] font-mono uppercase tracking-mono" :disabled="loading" @click="load">Retry</button>
    </div>
  </UiCard>

  <UiCard v-else-if="data && !hasAny" padding="p-8">
    <div class="text-center">
      <UiChipLabel tone="mute" class="mb-3">No data yet</UiChipLabel>
      <p class="text-[13px] text-mute max-w-sm mx-auto mb-4">Connect intervals.icu or Garmin and sync: progress needs a few weeks of sessions to show a trend.</p>
      <NuxtLink to="/settings/integrations" class="inline-block px-5 py-3 rounded-card-tight bg-ink text-bg text-sm font-medium">Connect a data source →</NuxtLink>
    </div>
  </UiCard>

  <div v-else-if="data" class="space-y-4 stagger">
    <!-- 1. The efficiency clouds -->
    <section class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <UiCard padding="p-4 md:p-5">
        <ProgressEfficiencyCloud v-if="data.run.cloud" :cloud="data.run.cloud" :from="from" :to="to" />
        <p v-else class="text-[13px] text-mute">No steady runs with heart rate yet: the run cloud appears after a few easy runs with a HR strap or watch.</p>
      </UiCard>
      <UiCard padding="p-4 md:p-5">
        <ProgressEfficiencyCloud v-if="data.bike.cloud" :cloud="data.bike.cloud" :from="from" :to="to" :default-source="data.bike.powerAtHrSource" />
        <p v-else class="text-[13px] text-mute">No steady rides with power and heart rate yet.</p>
      </UiCard>
    </section>

    <!-- 2. Small multiples on one time axis -->
    <UiCard padding="p-4 md:p-5">
      <div class="flex items-end justify-between gap-3 flex-wrap mb-3">
        <div>
          <UiMonoLabel class="mb-1">Then → now</UiMonoLabel>
          <p class="text-[12.5px] text-mute">Every chart shares the same dates. Up is always better (pace charts are flipped).</p>
        </div>
        <ProgressMarkersLegend :markers="markers" :from="from" :to="to" :phases="phases.length > 0" />
      </div>

      <div class="space-y-5">
        <div>
          <div class="flex items-center gap-2 mb-2"><span class="w-2 h-2 rounded-full" :style="{ background: sportColor('bike') }" /><span class="text-[11px] font-mono uppercase tracking-mono text-mute">Bike</span></div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <ProgressSmallMultiple title="FTP and best 20 minutes" term="ftp" :series="bikeSeries" :from="from" :to="to" :format="fmtW" better="higher" :markers="markers" :phases="phases" :epsilon="2" />
            <ProgressSmallMultiple term="ef" :title="`Power at ${data.bike.cloud?.refHr ?? '—'} bpm (${data.bike.powerAtHrSource} rides)`" :series="bikeHr" :from="from" :to="to" :format="fmtW" better="higher" :markers="markers" :epsilon="3" empty="Not enough steady rides" />
          </div>
        </div>
        <div>
          <div class="flex items-center gap-2 mb-2"><span class="w-2 h-2 rounded-full" :style="{ background: sportColor('run') }" /><span class="text-[11px] font-mono uppercase tracking-mono text-mute">Run</span></div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <ProgressSmallMultiple title="Threshold pace" term="threshold-pace" :series="runSeries" :from="from" :to="to" :format="fmtPace" better="lower" :markers="markers" :phases="phases" :epsilon="2" />
            <ProgressSmallMultiple term="ef" :title="`Easy pace at ${data.run.cloud?.refHr ?? '—'} bpm (GAP)`" :series="runHr" :from="from" :to="to" :format="fmtPace" better="lower" :markers="markers" :epsilon="4" empty="Not enough steady runs" />
          </div>
        </div>
        <div>
          <div class="flex items-center gap-2 mb-2"><span class="w-2 h-2 rounded-full" :style="{ background: sportColor('swim') }" /><span class="text-[11px] font-mono uppercase tracking-mono text-mute">Swim</span></div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <ProgressSmallMultiple title="CSS" term="css" :series="swimCss" :from="from" :to="to" :format="fmtSwim" better="lower" :markers="markers" :phases="phases" :epsilon="1" />
            <ProgressSmallMultiple title="Working pace on main sets" :series="swimWork" :from="from" :to="to" :format="fmtSwim" better="lower" :markers="markers" :epsilon="1.5" empty="Not enough pool swims with lengths" note="Median of the faster half of your freestyle lengths each swim: the main set, not warm-up or drills." />
          </div>
        </div>
        <div>
          <div class="flex items-center gap-2 mb-2"><span class="w-2 h-2 rounded-full bg-ink" /><span class="text-[11px] font-mono uppercase tracking-mono text-mute">Engine</span></div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <ProgressSmallMultiple title="Fitness (CTL)" term="ctl" :series="ctl" :from="from" :to="to" :format="(v) => v.toFixed(0)" better="higher" :markers="markers" :phases="phases" :epsilon="2" />
            <ProgressSmallMultiple title="VO₂max (Garmin)" term="vo2max" :series="vo2" :from="from" :to="to" :format="(v) => v.toFixed(0)" better="higher" :markers="markers" :epsilon="0.5" empty="No VO₂max from your watch" />
            <ProgressSmallMultiple title="Resting heart rate" term="resting-hr" :series="rhr" :from="from" :to="to" :format="(v) => `${v.toFixed(0)} bpm`" better="lower" :markers="markers" :epsilon="1" empty="No resting HR yet" />
          </div>
        </div>
      </div>
      <p class="text-[11px] font-mono text-mute-2 mt-4">"Stored" thresholds are the values your zones and load were computed with at the time, not tests.</p>
    </UiCard>

    <!-- 3. Curves through time -->
    <UiCard padding="p-4 md:p-5">
      <div class="flex items-end justify-between gap-3 flex-wrap mb-3">
        <div>
          <UiMonoLabel class="mb-1">Best efforts through time</UiMonoLabel>
          <p class="text-[12.5px] text-mute">Your best at every duration: this season against last season and all time.</p>
        </div>
        <div v-if="curves && curves.bike && curves.run" class="card-tight inline-flex p-0.5" role="group" aria-label="Sport">
          <button
            v-for="s in (['bike', 'run'] as const)"
            :key="s"
            type="button"
            class="px-3 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
            :class="curveSport === s ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
            :aria-pressed="curveSport === s"
            @click="curveSport = s"
          >
            {{ s === 'bike' ? 'Power' : 'Run pace' }}
          </button>
        </div>
      </div>
      <ClientOnly>
        <ProgressCurveChart v-if="curveSet" :key="curveSet.sport" :set="curveSet" :from="from" :to="to" />
        <p v-else-if="curvesError || (curves && !curves.bike && !curves.run)" class="text-[13px] text-mute">No best-effort curves available yet.</p>
        <UiSkeleton v-else class="h-56" />
        <template #fallback><UiSkeleton class="h-56" /></template>
      </ClientOnly>
    </UiCard>

    <!-- 4. Intensity mix -->
    <UiCard v-if="data.intensity" padding="p-4 md:p-5">
      <UiMonoLabel class="mb-1"><MetricTerm k="time-in-zone">Weekly intensity mix</MetricTerm></UiMonoLabel>
      <p class="text-[12.5px] text-mute mb-3">Where your riding and running time went each week, against what the plan's phase intends.</p>
      <ProgressIntensityMix :data="data.intensity" :from="range === '12w' ? from : data.intensity.weeks[0]!.weekStart" />
    </UiCard>
  </div>

  <div v-else class="space-y-4" role="status" aria-label="Loading progress">
    <UiSkeleton :tight="false" class="h-[420px]" />
    <UiSkeleton class="h-[260px]" />
    <UiSkeleton class="h-[220px]" />
  </div>
</template>
