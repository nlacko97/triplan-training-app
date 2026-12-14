<script setup lang="ts">
/**
 * Technique & efficiency, reduced to what you can act on:
 *   1. Focus: the few things that moved or stand out, each with something to try.
 *   2. Run form scorecard: five dynamics judged at your usual pace (pace
 *      removed), each with a status and what it means. One chart you switch
 *      between metrics, instead of six.
 *   3. Swim: distance per stroke x stroke rate (speed) with SWOLF as a trend.
 *   4. Details (collapsed): late-run fade table, training effect, sweat rate.
 * Evidence notes: ground contact has only a weak link to running economy
 * (Van Hooren 2024 review), so it is treated as a fatigue marker, not a goal;
 * cadence, bounce (vertical oscillation) and left/right symmetry carry more.
 * Data: GET /api/technique (cached summaries; no stream fetches).
 */
import type { TechniqueResponse, FormMetricKey } from '~~/shared/technique'
import { formatPace } from '~/composables/useFormat'
import { localTodayIso } from '~/utils/date'

definePageMeta({ middleware: 'auth' })

const api = useApi()
const days = ref(365)
const RANGES = [
  { v: 180, label: '6m' },
  { v: 365, label: '1y' },
  { v: 1100, label: 'All' },
]
const { data, status, error, refresh } = useCachedAsyncData<TechniqueResponse>(
  'technique',
  () => api<TechniqueResponse>('/api/technique', { query: { days: days.value } }),
  { watch: [days] },
)
const loading = computed(() => status.value === 'idle' || status.value === 'pending')

const dayNum = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000)
const dateLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: '2-digit' })

const run = computed(() => data.value?.run ?? null)
const hasDynamics = computed(() => (run.value?.rows.length ?? 0) >= 8)

/** Reference pace: the athlete's own median, rounded to 5 s. */
const refPace = computed(() => {
  const p = (run.value?.rows ?? []).map((r) => r.paceSecPerKm).sort((a, b) => a - b)
  if (!p.length) return 300
  return Math.round(p[Math.floor(p.length / 2)]! / 5) * 5
})

const META: Record<Exclude<FormMetricKey, 'balance'>, { label: string; unit: string; dec: number; better: 'lower' | 'higher' | 'neutral'; hint: string }> = {
  gct: { label: 'Ground contact', unit: 'ms', dec: 0, better: 'lower', hint: 'Time the foot stays down. Shorter is usually springier.' },
  vo: { label: 'Vertical oscillation', unit: 'mm', dec: 0, better: 'lower', hint: 'Bounce per step. Less wasted up-and-down.' },
  vr: { label: 'Vertical ratio', unit: '%', dec: 1, better: 'lower', hint: 'Bounce relative to step length. Lower is more economical.' },
  step: { label: 'Step length', unit: 'm', dec: 2, better: 'neutral', hint: 'Distance per step; moves inversely with cadence at a given pace.' },
  cadence: { label: 'Cadence', unit: 'spm', dec: 0, better: 'neutral', hint: 'Steps per minute.' },
}
const tiles = computed(() => {
  const adj = run.value?.adjusted ?? []
  return (Object.keys(META) as (keyof typeof META)[])
    .map((k) => {
      const a = adj.find((x) => x.metric === k)
      if (!a) return null
      const m = META[k]
      const at = a.intercept + a.slopePerMinKm * (refPace.value / 60)
      const shift = a.recent.meanResidual !== null && a.previous.meanResidual !== null ? a.recent.meanResidual - a.previous.meanResidual : null
      const band = a.residualSd * 0.5
      let tone: 'positive' | 'warn' | 'neutral' = 'neutral'
      if (shift !== null && Math.abs(shift) > band && m.better !== 'neutral') tone = (m.better === 'lower') === shift < 0 ? 'positive' : 'warn'
      return { key: k, ...m, at, shift, tone, nRecent: a.recent.n, nPrev: a.previous.n, r2: a.r2 }
    })
    .filter((t): t is NonNullable<typeof t> => t !== null)
})
const fmt = (v: number, d: number) => v.toFixed(d)
const signed = (v: number, d: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`

type WeeklyKey = 'gctRes' | 'voRes' | 'cadence' | 'step' | 'ef' | 'cost'
function weekly(key: WeeklyKey) {
  return (run.value?.weekly ?? []).map((w) => ({ x: dayNum(w.weekStart), y: (w[key] as number | null) ?? null, label: `Week of ${dateLabel(w.weekStart)} · ${w.n} run${w.n > 1 ? 's' : ''}` }))
}

const swimRows = computed(() => data.value?.swim.rows ?? [])
const swimPts = (k: 'strokesPer50' | 'strokeLengthM' | 'swolf50') => swimRows.value.map((r) => ({ x: dayNum(r.date), y: r[k], label: `${dateLabel(r.date)} · ${r.paceSecPer100 ? formatPace(r.paceSecPer100) : '—'}/100 m` }))

const teWeeks = computed(() => data.value?.device.weeks ?? [])
const tePts = (k: 'teAerobic' | 'teAnaerobic') => teWeeks.value.map((w) => ({ x: dayNum(w.weekStart), y: w[k], label: `Week of ${dateLabel(w.weekStart)} · ${w.sessions} sessions` }))
const sweatPts = computed(() => (data.value?.sweat.rows ?? []).filter((r) => r.tempC !== null).map((r) => ({ x: r.tempC!, y: r.mlPerHour, label: `${dateLabel(r.date)} · ${r.sport} ${r.durationMin} min`, highlight: false })))

const drifts = computed(() => (run.value?.drift ?? []).slice(-8).reverse())


/* ── Focus: insights with something to try ── */
const ACTIONS: Array<[RegExp, string]> = [
  [/^run-cadence/, 'Lift easy-run cadence by about 3–5% (metronome or music at a slightly higher beat) and re-check in four weeks.'],
  [/^run-vo/, 'Bounce is the form number most tied to economy. Cue "run quietly", add 6×20 s strides after easy runs, and do short pogo hops for ankle stiffness.'],
  [/^run-vr/, 'Vertical ratio drops when cadence rises at the same pace. Work on step rate first.'],
  [/^run-gct/, 'Contact time is a weak lever on its own. Treat it as a fatigue marker: if it rises late in runs, the fix is strength and long-run durability.'],
  [/^run-step/, 'Step length moves opposite to cadence at a given pace; read the two together before changing either.'],
  [/^run-balance/, 'Keep an eye on it for two weeks. If it stays beyond 2 points, add single-leg strength and mention it to a physio, especially with any niggle.'],
  [/^run-form-fade/, 'Finish one long run a week at goal pace for the last 20–30 minutes, and keep the gym work (single-leg squats, calf raises) going.'],
  [/^run-cost/, 'Economy follows strength and speed work: keep hill sprints, strides and a weekly threshold session.'],
  [/^run-ef/, 'Efficiency moves with heat and fatigue too. Compare only like-for-like easy runs before reading much into it.'],
  [/^swim-strokes/, 'Fewer strokes per length at the same pace is the goal. Keep the catch-up and fingertip-drag drills and swim some sets with a pull buoy.'],
  [/^sweat-rate/, 'Size drinks to the temperature of the session, not a flat number, and trial the plan in a long session.'],
]
const actionFor = (id: string) => ACTIONS.find(([re]) => re.test(id))?.[1] ?? null
const focus = computed(() =>
  [...(data.value?.insights ?? [])]
    .filter((i) => i.id !== 'sweat-rate')
    .sort((a, b) => (a.tone === 'warn' ? -1 : 0) - (b.tone === 'warn' ? -1 : 0))
    .slice(0, 3),
)
const openWhy = ref<string | null>(null)

/* ── Run scorecard ── */
const SCORE_ORDER: Array<Exclude<FormMetricKey, 'balance'>> = ['cadence', 'vo', 'vr', 'gct', 'step']
const SCORE_NOTE: Record<string, { meaning: string; better: string }> = {
  cadence: { meaning: 'Steps per minute. A modest rise tends to lower impact and bounce.', better: 'Higher is usually better, within reason.' },
  vo: { meaning: 'How far you bounce each step. Less wasted up and down.', better: 'Lower is better.' },
  vr: { meaning: 'Bounce relative to step length.', better: 'Lower is better.' },
  gct: { meaning: 'Time the foot stays down. A fatigue marker more than a goal.', better: 'Rising late in runs means tired legs.' },
  step: { meaning: 'Distance per step. Falls as cadence rises at the same pace.', better: 'Read together with cadence.' },
}
const scoreRows = computed(() => {
  const byKey = new Map(tiles.value.map((t) => [t.key, t]))
  return SCORE_ORDER.map((k) => byKey.get(k)).filter((t): t is NonNullable<typeof t> => !!t).map((t) => {
    const status = t.shift === null ? { label: 'Not enough runs', tone: 'neutral' as const } : t.tone === 'positive' ? { label: 'Improving', tone: 'positive' as const } : t.tone === 'warn' ? { label: 'Slipping', tone: 'warn' as const } : { label: 'Steady', tone: 'neutral' as const }
    return { ...t, status, note: SCORE_NOTE[t.key]! }
  })
})
const balanceOff = computed(() => (run.value?.balance ? Math.abs(run.value.balance.meanPct - 50) : null))

/* ── One chart, several metrics ── */
type ChartKey = 'cadence' | 'bounce' | 'contact' | 'economy' | 'efficiency'
const CHARTS: Record<ChartKey, { label: string; hint: string; key: WeeklyKey; unit: string; dec: number; invert: boolean; ref?: number }> = {
  cadence: { label: 'Cadence', hint: 'Weekly average, steps per minute (pace mix affects it).', key: 'cadence', unit: 'spm', dec: 0, invert: false },
  bounce: { label: 'Bounce', hint: 'Vertical oscillation vs your pace trend, mm. Below 0 is better than usual.', key: 'voRes', unit: 'mm', dec: 1, invert: true, ref: 0 },
  contact: { label: 'Ground contact', hint: 'Contact time vs your pace trend, ms. Below 0 is better than usual.', key: 'gctRes', unit: 'ms', dec: 0, invert: true, ref: 0 },
  economy: { label: 'Economy', hint: 'Watch run power per unit of speed, J/m. Lower means fewer watts for the same speed.', key: 'cost', unit: 'J/m', dec: 0, invert: true },
  efficiency: { label: 'Efficiency', hint: 'Grade-adjusted speed per heartbeat. Heat and fatigue move it too.', key: 'ef', unit: '', dec: 2, invert: false },
}
const chartKey = ref<ChartKey>('cadence')
const chartDef = computed(() => CHARTS[chartKey.value])

/* ── Swim ── */
const swimSummary = computed(() => {
  const rows = swimRows.value
  if (rows.length < 4) return null
  const t = dayNum(data.value?.today ?? localTodayIso())
  const recent = rows.filter((r) => t - dayNum(r.date) < 42)
  const prev = rows.filter((r) => t - dayNum(r.date) >= 42 && t - dayNum(r.date) < 180)
  const avg = (xs: Array<number | null>) => {
    const v = xs.filter((x): x is number => x !== null)
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
  }
  const mk = (label: string, unit: string, dec: number, pick: (r: (typeof rows)[number]) => number | null, better: 'lower' | 'higher') => {
    const now = avg(recent.map(pick))
    const before = avg(prev.map(pick))
    const diff = now !== null && before !== null ? now - before : null
    return { label, unit, dec, now, diff, good: diff === null || Math.abs(diff) < 10 ** -(dec + 0.5) ? null : (better === 'lower') === diff < 0 }
  }
  return {
    recentN: recent.length,
    stats: [
      mk('Distance per stroke', 'm', 2, (r) => r.strokeLengthM, 'higher'),
      mk('Stroke rate', 'spm', 0, (r) => r.strokeRate, 'higher'),
      mk('Strokes per 50 m', '', 1, (r) => r.strokesPer50, 'lower'),
      mk('SWOLF per 50 m', '', 0, (r) => r.swolf50, 'lower'),
    ],
  }
})
const swimChart = ref<'dps' | 'strokes' | 'swolf'>('dps')
const swimChartPts = computed(() => swimPts(swimChart.value === 'dps' ? 'strokeLengthM' : swimChart.value === 'strokes' ? 'strokesPer50' : 'swolf50'))
const showDetails = ref(false)

const TONE = { positive: 'var(--positive)', warn: 'var(--warn)', info: 'var(--mute)', neutral: 'var(--mute)' } as const
const cap = 'text-[11px] font-mono uppercase tracking-mono text-mute'
</script>

<template>
  <div class="pt-3 pb-2 text-[11px] font-mono uppercase tracking-mono flex items-center justify-between text-mute-2">
    <span>TriPlan / Technique</span>
    <span v-if="loading" class="flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full pulse bg-accent" />Loading</span>
  </div>

  <header class="pt-3 pb-5">
    <UiMonoLabel class="mb-1.5">Form &amp; efficiency</UiMonoLabel>
    <div class="flex items-end justify-between gap-4 flex-wrap">
      <h1 class="font-display font-extrabold text-[32px] md:text-[44px] leading-[0.92] tracking-tight">How well<br />you move.</h1>
      <div class="flex gap-1.5" role="group" aria-label="Range">
        <button
          v-for="r in RANGES"
          :key="r.v"
          type="button"
          class="px-3 py-1.5 rounded-full border text-[11px] font-mono uppercase tracking-mono transition"
          :class="days === r.v ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink hover:border-ink'"
          :aria-pressed="days === r.v"
          @click="days = r.v"
        >{{ r.label }}</button>
      </div>
    </div>
  </header>

  <div v-if="error" class="card-tight px-4 py-3 mb-3 text-[12.5px] font-mono text-warn flex justify-between gap-3" role="alert">
    <span>Couldn't load technique data: {{ error.message }}</span>
    <button type="button" class="underline hover:text-ink" @click="() => refresh()">Retry</button>
  </div>

  <div v-else-if="data" class="space-y-8">
    <!-- 1. Focus -->
    <section v-if="focus.length" aria-label="What to work on" class="space-y-3">
      <UiMonoLabel>What to work on</UiMonoLabel>
      <ul class="space-y-2.5">
        <li v-for="i in focus" :key="i.id" class="card-tight p-4 flex gap-3" :style="{ borderLeft: `3px solid ${TONE[i.tone]}` }">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 mb-1">
              <span :class="cap">{{ i.sport === 'all' ? 'Body' : i.sport }}</span>
              <span class="text-[10.5px] font-mono uppercase tracking-mono" :style="{ color: TONE[i.tone] }">{{ i.tone === 'positive' ? 'going well' : i.tone === 'warn' ? 'needs attention' : 'worth knowing' }}</span>
            </div>
            <div class="font-display font-bold text-[16px] leading-snug">{{ i.title }}</div>
            <p v-if="actionFor(i.id)" class="text-[13px] text-ink-2 leading-snug mt-1.5"><span class="font-semibold">Try:</span> {{ actionFor(i.id) }}</p>
            <button type="button" class="mt-2 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition" :aria-expanded="openWhy === i.id" @click="openWhy = openWhy === i.id ? null : i.id">
              {{ openWhy === i.id ? 'Hide the numbers' : 'The numbers' }}
            </button>
            <p v-if="openWhy === i.id" class="text-[12px] text-mute leading-snug mt-1.5">{{ i.detail }}</p>
          </div>
        </li>
      </ul>
    </section>

    <!-- 2. Run form -->
    <section class="space-y-4">
      <UiMonoLabel>Run form</UiMonoLabel>
      <UiCard v-if="!hasDynamics" padding="p-6">
        <p class="text-[13px] text-mute leading-relaxed">
          Not enough runs with running dynamics yet ({{ run?.rows.length ?? 0 }}). Ground contact time, vertical oscillation and step length come from the watch (with an HRM-Pro / running pod where needed) and sync through intervals.icu or Garmin.
        </p>
      </UiCard>
      <template v-else>
        <UiCard padding="p-0">
          <div class="px-5 pt-4 pb-3">
            <p class="text-[12.5px] text-mute leading-snug">
              At your usual <span class="font-mono text-ink">{{ formatPace(refPace) }}/km</span>, and how the last 4 weeks compare with the 8 before. Pace is taken out, so running faster does not read as better form.
            </p>
          </div>
          <ul class="divide-y divide-line/60 border-t border-line/60">
            <li v-for="t in scoreRows" :key="t.key" class="px-5 py-3.5 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.3fr)_150px_minmax(0,1fr)] gap-x-4 gap-y-1 items-center">
              <div class="min-w-0">
                <div class="text-[13.5px] font-semibold">{{ t.label }}</div>
                <div class="text-[12px] text-mute leading-snug">{{ t.note.meaning }} {{ t.note.better }}</div>
                <LearnWhy slug="running-dynamics" class="mt-1" />
              </div>
              <div class="text-right sm:text-left">
                <div class="font-display font-extrabold text-[22px] leading-none tnum">{{ fmt(t.at, t.dec) }}<span class="text-[11px] font-mono text-mute-2 ml-1">{{ t.unit }}</span></div>
                <div v-if="t.shift !== null" class="text-[11px] font-mono tnum mt-1" :style="{ color: TONE[t.tone] }">{{ signed(t.shift, t.dec === 0 ? 1 : t.dec + 1) }} {{ t.unit }}</div>
              </div>
              <div class="col-span-2 sm:col-span-1">
                <span class="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-mono px-2 py-0.5 rounded-full border" :style="{ color: TONE[t.status.tone], borderColor: `color-mix(in srgb, ${TONE[t.status.tone]} 35%, transparent)` }">
                  <span class="w-1.5 h-1.5 rounded-full" :style="{ background: TONE[t.status.tone] }" />{{ t.status.label }}
                </span>
              </div>
            </li>
            <li v-if="run!.balance" class="px-5 py-3.5 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.3fr)_150px_minmax(0,1fr)] gap-x-4 gap-y-1 items-center">
              <div>
                <div class="text-[13.5px] font-semibold">Left / right balance</div>
                <div class="text-[12px] text-mute leading-snug">Share of ground contact per foot. A steady gap beyond 2 points is worth a look.</div>
              </div>
              <div class="font-display font-extrabold text-[22px] leading-none tnum text-right sm:text-left whitespace-nowrap">{{ fmt(run!.balance.meanPct, 1) }}<span class="text-mute-2"> / </span>{{ fmt(100 - run!.balance.meanPct, 1) }}</div>
              <div class="col-span-2 sm:col-span-1">
                <span class="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-mono px-2 py-0.5 rounded-full border" :style="{ color: (balanceOff ?? 0) >= 2 ? TONE.warn : TONE.positive, borderColor: `color-mix(in srgb, ${(balanceOff ?? 0) >= 2 ? TONE.warn : TONE.positive} 35%, transparent)` }">
                  <span class="w-1.5 h-1.5 rounded-full" :style="{ background: (balanceOff ?? 0) >= 2 ? TONE.warn : TONE.positive }" />{{ (balanceOff ?? 0) >= 2 ? 'Uneven' : 'Even' }}
                </span>
              </div>
            </li>
          </ul>
        </UiCard>

        <UiCard tight padding="p-4">
          <div class="flex items-center justify-between gap-3 flex-wrap mb-1">
            <div :class="cap">Weekly trend</div>
            <div class="flex flex-wrap gap-1" role="tablist" aria-label="Metric">
              <button
                v-for="(c, k) in CHARTS"
                :key="k"
                type="button"
                role="tab"
                :aria-selected="chartKey === k"
                class="px-2.5 py-1 rounded-full text-[11px] font-mono uppercase tracking-mono border transition"
                :class="chartKey === k ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink hover:border-ink'"
                @click="chartKey = k"
              >{{ c.label }}</button>
            </div>
          </div>
          <p class="text-[11.5px] text-mute-2 mb-2">{{ chartDef.hint }}</p>
          <ClientOnly>
            <TechniqueChart :key="chartKey" :points="weekly(chartDef.key)" :unit="chartDef.unit" :dec="chartDef.dec" :ref-y="chartDef.ref ?? null" :invert="chartDef.invert" :desc="`Weekly ${chartDef.label}`" />
            <template #fallback><div class="h-[150px]" /></template>
          </ClientOnly>
        </UiCard>
      </template>
    </section>

    <!-- 3. Swim -->
    <section class="space-y-4">
      <div class="flex items-baseline justify-between gap-3">
        <UiMonoLabel>Swim technique</UiMonoLabel>
        <LearnWhy slug="swim-metrics" label="What these mean" />
      </div>
      <UiCard v-if="!swimSummary" padding="p-6">
        <p class="text-[13px] text-mute leading-relaxed">Needs a few pool swims that logged strokes (drill-mode sets carry no stroke counts).</p>
      </UiCard>
      <template v-else>
        <p class="text-[12.5px] text-mute leading-snug max-w-3xl">
          Speed is distance per stroke times stroke rate. Last 6 weeks ({{ swimSummary.recentN }} swims) against the months before. SWOLF is only comparable within the same pool length.
        </p>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
          <UiCard v-for="st in swimSummary.stats" :key="st.label" tight padding="p-4">
            <div :class="cap">{{ st.label }}</div>
            <div class="mt-1.5 font-display font-extrabold text-[26px] leading-none tnum">{{ st.now === null ? '—' : fmt(st.now, st.dec) }}<span v-if="st.unit" class="text-[11px] font-mono text-mute-2 ml-1">{{ st.unit }}</span></div>
            <div v-if="st.diff !== null" class="mt-2 text-[11.5px] font-mono tnum" :style="{ color: st.good === null ? TONE.neutral : st.good ? TONE.positive : TONE.warn }">
              {{ signed(st.diff, st.dec + (st.dec === 0 ? 0 : 0)) }} <span class="text-mute-2">vs before</span>
            </div>
          </UiCard>
        </div>
        <UiCard tight padding="p-4">
          <div class="flex items-center justify-between gap-3 flex-wrap mb-2">
            <div :class="cap">Per swim</div>
            <div class="flex gap-1" role="tablist" aria-label="Swim metric">
              <button
                v-for="o in ([['dps', 'Distance per stroke'], ['strokes', 'Strokes / 50 m'], ['swolf', 'SWOLF']] as const)"
                :key="o[0]"
                type="button"
                role="tab"
                :aria-selected="swimChart === o[0]"
                class="px-2.5 py-1 rounded-full text-[11px] font-mono uppercase tracking-mono border transition"
                :class="swimChart === o[0] ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink hover:border-ink'"
                @click="swimChart = o[0]"
              >{{ o[1] }}</button>
            </div>
          </div>
          <ClientOnly>
            <TechniqueChart :key="swimChart" :points="swimChartPts" :unit="swimChart === 'dps' ? 'm' : ''" :dec="swimChart === 'dps' ? 2 : swimChart === 'strokes' ? 1 : 0" :invert="swimChart !== 'dps'" desc="Swim metric per session" />
            <template #fallback><div class="h-[150px]" /></template>
          </ClientOnly>
        </UiCard>
      </template>
    </section>

    <!-- 4. Details -->
    <section>
      <button
        type="button"
        class="w-full flex items-center justify-between card-tight px-5 py-4 text-left hover:border-ink transition focus-coral"
        :aria-expanded="showDetails"
        @click="showDetails = !showDetails"
      >
        <span>
          <span class="block text-[13px] font-semibold">More detail</span>
          <span class="block text-[12px] text-mute mt-0.5">Late-run form fade, training effect, sweat rate</span>
        </span>
        <span class="text-mute text-[18px] leading-none">{{ showDetails ? '−' : '+' }}</span>
      </button>

      <div v-if="showDetails" class="mt-4 space-y-4">
        <UiCard v-if="drifts.length" tight padding="p-4">
          <div :class="cap">Form fade within a run · first third → last third</div>
          <div class="overflow-x-auto mt-2">
            <table class="w-full text-[12px] min-w-[480px]">
              <thead>
                <tr class="text-left text-[11px] font-mono uppercase tracking-mono text-mute-2">
                  <th class="font-normal pb-1.5 pr-3">Run</th>
                  <th class="font-normal pb-1.5 pr-3 text-right">Ground contact</th>
                  <th class="font-normal pb-1.5 pr-3 text-right">Step length</th>
                  <th class="font-normal pb-1.5 pr-3 text-right">Cadence</th>
                  <th class="font-normal pb-1.5 pr-3 text-right">HR</th>
                  <th class="font-normal pb-1.5 text-right">Pace</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="d in drifts" :key="d.externalId" class="border-t border-line/60">
                  <td class="py-1.5 pr-3">
                    <NuxtLink :to="`/activities/${d.externalId}`" class="hover:underline">{{ d.title }}</NuxtLink>
                    <span class="text-mute-2 font-mono text-[11px] ml-1.5">{{ dateLabel(d.date) }}</span>
                  </td>
                  <td class="py-1.5 pr-3 text-right font-mono tnum">{{ d.drift.gctPct === null ? '—' : `${signed(d.drift.gctPct, 1)}%` }}</td>
                  <td class="py-1.5 pr-3 text-right font-mono tnum">{{ d.drift.stepPct === null ? '—' : `${signed(d.drift.stepPct, 1)}%` }}</td>
                  <td class="py-1.5 pr-3 text-right font-mono tnum">{{ d.drift.cadencePct === null ? '—' : `${signed(d.drift.cadencePct, 1)}%` }}</td>
                  <td class="py-1.5 pr-3 text-right font-mono tnum">{{ d.drift.hrPct === null ? '—' : `${signed(d.drift.hrPct, 1)}%` }}</td>
                  <td class="py-1.5 text-right font-mono tnum">{{ d.drift.pacePct === null ? '—' : `${signed(d.drift.pacePct, 1)}%` }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="text-[11px] text-mute-2 mt-2">Longer ground contact and shorter steps late in a run mean the legs are tiring. A faster finish shortens contact on its own.</p>
        </UiCard>

        <div class="grid gap-3 lg:grid-cols-3">
          <UiCard tight padding="p-4">
            <div :class="cap">Aerobic training effect · weekly</div>
            <p class="text-[11.5px] text-mute-2 mb-2">Garmin 0–5 per session: 3 maintaining, 4 improving, 5 overreaching.</p>
            <ClientOnly><TechniqueChart :points="tePts('teAerobic')" :dec="1" desc="Weekly aerobic training effect" /><template #fallback><div class="h-[150px]" /></template></ClientOnly>
          </UiCard>
          <UiCard tight padding="p-4">
            <div :class="cap">Anaerobic training effect · weekly</div>
            <p class="text-[11.5px] text-mute-2 mb-2">How much high-intensity work the week held.</p>
            <ClientOnly><TechniqueChart :points="tePts('teAnaerobic')" :dec="1" desc="Weekly anaerobic training effect" /><template #fallback><div class="h-[150px]" /></template></ClientOnly>
          </UiCard>
          <UiCard tight padding="p-4">
            <div :class="cap">Sweat rate vs temperature</div>
            <p class="text-[11.5px] text-mute-2 mb-2">Garmin estimate, median {{ data.sweat.medianMlPerHour ? Math.round(data.sweat.medianMlPerHour) : '—' }} mL/h. Size fluids by heat.</p>
            <ClientOnly><TechniqueChart :points="sweatPts" mode="scatter" unit="mL/h" :x-format="(x) => `${Math.round(x)}°`" desc="Sweat rate against temperature" /><template #fallback><div class="h-[150px]" /></template></ClientOnly>
          </UiCard>
        </div>
      </div>
    </section>
  </div>

  <div v-else class="space-y-4" role="status" aria-label="Loading technique">
    <UiSkeleton class="h-[140px]" />
    <UiSkeleton :tight="false" class="h-[320px]" />
  </div>
</template>
