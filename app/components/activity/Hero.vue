<script setup lang="ts">
/**
 * The story of the session in one glance: what it was (sport, title, date),
 * how it went (a deterministic one-line verdict), the handful of numbers that
 * matter for THIS sport, and — when the plan matched it — planned vs done.
 *
 * Paces are moving paces (distance ÷ moving time). Elevation shows its source
 * (watch barometer vs intervals.icu estimate) because the two disagree a lot.
 */
import type { ActivityDetail, ActivityExtras, ActivityPlanMatch } from '~~/server/services/replay/types'
import { fmtClock, fmtPace, planCompliance, type Verdict } from '~~/server/services/replay/analysis'
import { isoToLocalDate } from '~/composables/useFormat'

const props = defineProps<{
  activity: ActivityDetail
  extras: ActivityExtras
  /** Null while the lap structure is still loading. */
  verdict: Verdict | null
  plan: ActivityPlanMatch | null
  cadenceScale: number
}>()

const a = computed(() => props.activity)
const sport = computed(() => a.value.sport)

const dateLine = computed(() => {
  const d = isoToLocalDate(a.value.date)
  const date = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  const time = a.value.startTime ? a.value.startTime.slice(11, 16) : null
  return time ? `${date} · ${time}` : date
})

const movingSec = computed(() => a.value.movingTimeSec ?? a.value.durationSec ?? null)
const elapsedSec = computed(() => a.value.elapsedTimeSec ?? null)
const stoppedSec = computed(() => (movingSec.value !== null && elapsedSec.value !== null ? Math.max(0, elapsedSec.value - movingSec.value) : null))
/** Moving speed = distance ÷ moving time. */
const movingSpeed = computed(() => (a.value.distanceM && movingSec.value ? a.value.distanceM / movingSec.value : null))

const subSport = computed(() => {
  const raw = (a.value.rawSport ?? '').toLowerCase()
  if (a.value.isTrainer || raw.includes('virtual')) return 'Indoor'
  if (raw.includes('trail')) return 'Trail'
  if (sport.value === 'swim') return props.extras.poolLengthM ? `${props.extras.poolLengthM} m pool` : raw.includes('open') ? 'Open water' : null
  if (sport.value === 'bike') return 'Road'
  return null
})

const elevation = computed(() => {
  const g = a.value.elevationGainM
  if (!g || g < 1) return null
  const src = props.extras.elevationSource === 'device' ? 'from watch' : 'estimated'
  return { text: `+${Math.round(g)} m`, src }
})

/** `term` / `subTerm` put a <MetricTerm> explainer on the label / the sub-line's metric. */
type Metric = { key: string; label: string; value: string; unit?: string; sub?: string; term?: string; subTerm?: { k: string; label: string; value: string } }

const metrics = computed<Metric[]>(() => {
  const x = a.value
  const out: Metric[] = []
  const time: Metric = {
    key: 'time',
    label: sport.value === 'strength' ? 'Duration' : 'Moving time',
    value: movingSec.value ? fmtClock(movingSec.value) : '—',
    sub: stoppedSec.value !== null && stoppedSec.value >= 30 && elapsedSec.value ? `${fmtClock(elapsedSec.value)} elapsed · ${fmtClock(stoppedSec.value)} stopped` : undefined,
  }
  const hr: Metric | null = x.avgHr ? { key: 'hr', label: 'Heart rate', value: `${Math.round(x.avgHr)}`, unit: 'bpm', sub: x.maxHr ? `max ${Math.round(x.maxHr)}` : undefined } : null
  const km = (m: number) => (m >= 10000 ? (m / 1000).toFixed(1) : (m / 1000).toFixed(2))

  if (sport.value === 'bike') {
    out.push(time)
    if (x.distanceM) out.push({ key: 'dist', label: 'Distance', value: km(x.distanceM), unit: 'km', sub: [movingSpeed.value ? `${(movingSpeed.value * 3.6).toFixed(1)} km/h` : null, elevation.value ? `${elevation.value.text} ${elevation.value.src}` : null].filter(Boolean).join(' · ') || undefined })
    if (x.weightedAvgPower) out.push({ key: 'np', label: 'Normalized power', term: 'np', value: `${Math.round(x.weightedAvgPower)}`, unit: 'W', sub: x.avgPower ? `avg ${Math.round(x.avgPower)} W` : undefined })
    else if (x.avgPower) out.push({ key: 'ap', label: 'Avg power', value: `${Math.round(x.avgPower)}`, unit: 'W' })
    if (x.trainingLoad) out.push({ key: 'tss', label: 'Load', term: 'tss', value: `${Math.round(x.trainingLoad)}`, unit: 'TSS', subTerm: x.intensity ? { k: 'if', label: 'IF', value: x.intensity.toFixed(2) } : undefined })
    if (hr) out.push(hr)
  } else if (sport.value === 'run') {
    out.push(time)
    if (x.distanceM) out.push({ key: 'dist', label: 'Distance', value: km(x.distanceM), unit: 'km', sub: elevation.value ? `${elevation.value.text} ${elevation.value.src}` : undefined })
    if (movingSpeed.value) out.push({ key: 'pace', label: 'Moving pace', value: fmtPace(movingSpeed.value, 'run'), unit: '/km', sub: x.gradeAdjustedPaceSecondsPerKm ? `GAP ${fmtPace(1000 / x.gradeAdjustedPaceSecondsPerKm, 'run')}` : undefined })
    if (hr) out.push(hr)
    if (x.avgCadence) out.push({ key: 'cad', label: 'Cadence', value: `${Math.round(x.avgCadence * props.cadenceScale)}`, unit: 'spm', sub: x.trainingLoad ? `${Math.round(x.trainingLoad)} TSS` : undefined })
    else if (x.trainingLoad) out.push({ key: 'tss', label: 'Load', term: 'tss', value: `${Math.round(x.trainingLoad)}`, unit: 'TSS' })
  } else if (sport.value === 'swim') {
    out.push(time)
    if (x.distanceM) out.push({ key: 'dist', label: 'Distance', value: Math.round(x.distanceM).toLocaleString('en-US'), unit: 'm', sub: props.extras.lengths ? `${props.extras.lengths} lengths` : undefined })
    if (movingSpeed.value) out.push({ key: 'pace', label: 'Moving pace', value: fmtPace(movingSpeed.value, 'swim'), unit: '/100m', sub: props.extras.thresholdSpeed ? `CSS ${fmtPace(props.extras.thresholdSpeed, 'swim')}` : undefined })
    if (hr) out.push(hr)
    if (x.avgCadence) out.push({ key: 'spm', label: 'Stroke rate', value: `${Math.round(x.avgCadence)}`, unit: 'spm', sub: x.trainingLoad ? `${Math.round(x.trainingLoad)} TSS` : undefined })
    else if (x.trainingLoad) out.push({ key: 'tss', label: 'Load', term: 'tss', value: `${Math.round(x.trainingLoad)}`, unit: 'TSS' })
  } else {
    out.push(time)
    if (x.distanceM && x.distanceM > 100) out.push({ key: 'dist', label: 'Distance', value: km(x.distanceM), unit: 'km' })
    if (hr) out.push(hr)
    if (x.trainingLoad) out.push({ key: 'tss', label: 'Load', term: 'tss', value: `${Math.round(x.trainingLoad)}`, unit: 'TSS' })
    if (x.perceivedExertion) out.push({ key: 'rpe', label: 'Effort', value: `${Math.round(x.perceivedExertion)}`, unit: '/10 RPE' })
  }
  return out
})

const compliance = computed(() => {
  const p = props.plan
  if (!p) return null
  const actualMin = movingSec.value ? movingSec.value / 60 : null
  return planCompliance(p.durationMin, actualMin)
})
const planTarget = computed(() => {
  const t = props.plan?.target
  if (!t) return null
  return [t.zone, t.power, t.pacePerKm, t.heartRate].filter(Boolean).join(' · ') || null
})
function fmtMin(min: number | null): string {
  if (!min) return '—'
  const h = Math.floor(Math.round(min) / 60)
  const m = Math.round(min) % 60
  return h ? `${h}h${m ? String(m).padStart(2, '0') : ''}` : `${m}′`
}
const toneClass: Record<string, string> = { positive: 'text-positive', warn: 'text-warn', danger: 'text-danger', neutral: 'text-mute' }
const toneBg: Record<string, string> = { positive: 'bg-positive', warn: 'bg-warn', danger: 'bg-danger', neutral: 'bg-mute-2' }

// The Learn article behind the verdict's session type ("Why?" next to the label).
const verdictWhy = computed(() => {
  const k = props.verdict?.kind
  if (!k || k === 'strength' || k === 'other' || k === 'swim') return null
  if (k === 'race') return 'pacing'
  if (k === 'long') return 'long-sessions'
  return 'intensity-zones'
})
</script>

<template>
  <header class="relative">
    <!-- eyebrow -->
    <div class="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11px] font-mono uppercase tracking-mono text-mute">
      <span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-bold text-ink" :style="{ background: sportTint(sport, 0.16), boxShadow: `inset 0 0 0 1px ${sportTint(sport, 0.35)}` }">
        <svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" :style="{ stroke: sportColor(sport) }" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="sportIcon(sport)" /></svg>
        {{ sportLabel(sport) }}
      </span>
      <span v-if="subSport">{{ subSport }}</span>
      <span v-if="activity.isRace" class="rounded-full bg-accent px-2 py-0.5 font-bold text-on-dark">Race</span>
      <span aria-hidden="true" class="text-mute-2">/</span>
      <time :datetime="activity.startTime ?? activity.date">{{ dateLine }}</time>
    </div>

    <h1 class="font-display-x text-[40px] font-extrabold leading-[0.88] tracking-tight text-ink sm:text-[52px] md:text-[68px] [overflow-wrap:anywhere]">
      {{ activity.title }}
    </h1>

    <!-- verdict -->
    <div class="mt-5 max-w-3xl border-l-2 pl-4" :style="{ borderColor: sportColor(sport) }">
      <template v-if="verdict">
        <div class="mb-1 flex items-center gap-2 text-[11px] font-mono uppercase tracking-mono">
          <span class="h-1.5 w-1.5 rounded-full" :class="toneBg[verdict.tone]" aria-hidden="true" />
          <span class="text-ink">{{ verdict.label }}</span>
          <LearnWhy v-if="verdictWhy" :slug="verdictWhy" class="ml-1" />
        </div>
        <p class="text-[17px] font-medium leading-snug text-ink-2 md:text-[20px]">{{ verdict.headline }}</p>
      </template>
      <div v-else aria-busy="true" aria-label="Reading the session">
        <div class="mb-2 h-2.5 w-28 animate-pulse rounded-full bg-line" />
        <div class="h-5 w-full max-w-xl animate-pulse rounded-full bg-line/70" />
      </div>
    </div>

    <!-- key numbers -->
    <dl class="mt-7 grid grid-cols-2 gap-px border-y border-line bg-line md:grid-cols-[repeat(var(--cols),minmax(0,1fr))]" :style="{ '--cols': metrics.length }">
      <div
        v-for="(m, i) in metrics"
        :key="m.key"
        class="min-w-0 bg-bg py-4 pr-3 md:pl-5 md:first:pl-0"
        :class="[
          metrics.length % 2 === 1 && i === 0 ? 'col-span-2 md:col-span-1' : '',
          (metrics.length % 2 === 1 ? i === 0 || i % 2 === 1 : i % 2 === 0) ? 'pl-0' : 'pl-4',
        ]"
      >
        <dt class="mb-1.5 text-[11px] font-mono uppercase tracking-mono text-mute"><MetricTerm v-if="m.term" :k="m.term">{{ m.label }}</MetricTerm><template v-else>{{ m.label }}</template></dt>
        <dd>
          <span class="font-display-x text-[34px] font-extrabold leading-none tracking-tight text-ink tnum md:text-[42px]">{{ m.value }}</span>
          <span v-if="m.unit" class="ml-1 text-[11px] font-mono text-mute">{{ m.unit }}</span>
          <span v-if="m.subTerm" class="mt-1.5 block truncate text-[11px] font-mono text-mute-2 tnum"><MetricTerm :k="m.subTerm.k">{{ m.subTerm.label }}</MetricTerm> {{ m.subTerm.value }}</span>
          <span v-else-if="m.sub" class="mt-1.5 block truncate text-[11px] font-mono text-mute-2 tnum">{{ m.sub }}</span>
        </dd>
      </div>
    </dl>

    <!-- plan compliance -->
    <NuxtLink
      v-if="plan"
      :to="`/plan?week=${plan.weekNumber}`"
      class="group mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card-tight border border-line bg-card px-4 py-3 transition hover:border-ink/30 focus-coral"
    >
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute">Plan · week {{ plan.weekNumber }}</span>
      <span class="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-ink">
        {{ plan.title }}<span v-if="planTarget" class="ml-2 font-mono text-[11px] font-normal text-mute">{{ planTarget }}</span>
      </span>
      <span class="flex items-center gap-3 font-mono text-[12px] tnum">
        <span class="text-mute">{{ fmtMin(plan.durationMin) }} planned</span>
        <svg viewBox="0 0 24 24" class="h-3 w-3 text-mute-2" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
        <span class="text-ink">{{ fmtMin(movingSec ? movingSec / 60 : null) }} done</span>
        <span v-if="compliance" class="font-bold" :class="toneClass[compliance.tone]">{{ compliance.pct }}% · {{ compliance.phrase }}</span>
      </span>
    </NuxtLink>
  </header>
</template>
