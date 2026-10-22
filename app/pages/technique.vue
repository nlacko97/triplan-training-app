<script setup lang="ts">
/**
 * Technique & efficiency: what the watch records beyond pace and HR.
 *   Run form  – Garmin running dynamics (ground contact, oscillation, step
 *               length, cadence, L/R balance) judged after removing the effect
 *               of pace, plus within-run fade and running economy.
 *   Swim      – freestyle strokes and SWOLF per 50 m, from FIT lengths.
 *   Load      – Garmin training effect per week; sweat rate vs temperature.
 * Data: GET /api/technique (cached summaries; no stream fetches).
 */
import type { TechniqueResponse, PaceAdjusted, FormMetricKey } from '~~/shared/technique'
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
const { data, status, error, refresh } = await useAsyncData<TechniqueResponse>(
  'technique',
  () => api<TechniqueResponse>('/api/technique', { query: { days: days.value } }),
  { server: false, watch: [days] },
)
const loading = computed(() => status.value === 'idle' || status.value === 'pending')

const dayNum = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000)
const dateLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: '2-digit' })
const paceX = (x: number) => formatPace(x * 60)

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

function scatter(metric: FormMetricKey) {
  const rows = run.value?.rows ?? []
  const a = run.value?.adjusted.find((x) => x.metric === metric) as PaceAdjusted | undefined
  const read = { gct: (r: (typeof rows)[number]) => r.gctMs, vo: (r: (typeof rows)[number]) => r.voMm, vr: (r: (typeof rows)[number]) => r.vrPct, step: (r: (typeof rows)[number]) => r.stepM, cadence: (r: (typeof rows)[number]) => r.cadence, balance: (r: (typeof rows)[number]) => r.balancePct }[metric]
  const cutoff = dayNum(data.value?.today ?? localTodayIso()) - 28
  const pts = rows.map((r) => ({ x: r.paceSecPerKm / 60, y: read(r), label: `${dateLabel(r.date)} · ${formatPace(r.paceSecPerKm)}/km`, highlight: dayNum(r.date) >= cutoff }))
  const xs = pts.map((p) => p.x)
  const fit: [number, number, number, number] | null = a && xs.length ? [Math.min(...xs), a.intercept + a.slopePerMinKm * Math.min(...xs), Math.max(...xs), a.intercept + a.slopePerMinKm * Math.max(...xs)] : null
  return { pts, fit }
}
const gctScatter = computed(() => scatter('gct'))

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

  <div v-else-if="data" class="space-y-10">
    <!-- Insights -->
    <section v-if="data.insights.length" class="space-y-3" aria-label="Insights">
      <UiMonoLabel>What stands out</UiMonoLabel>
      <ul class="grid gap-3 md:grid-cols-2">
        <li v-for="i in data.insights.slice(0, 6)" :key="i.id" class="card-tight p-4">
          <div class="flex items-center gap-2 mb-1.5">
            <span class="w-1.5 h-1.5 rounded-full" :style="{ background: TONE[i.tone] }" />
            <span :class="cap">{{ i.sport === 'all' ? 'Body' : i.sport }}</span>
          </div>
          <div class="font-display font-bold text-[16px] leading-snug mb-1">{{ i.title }}</div>
          <p class="text-[12.5px] text-ink-2 leading-snug">{{ i.detail }}</p>
        </li>
      </ul>
    </section>

    <!-- Run form -->
    <section class="space-y-4">
      <UiMonoLabel>Run form</UiMonoLabel>
      <UiCard v-if="!hasDynamics" padding="p-6">
        <p class="text-[13px] text-mute leading-relaxed">
          Not enough runs with running dynamics yet ({{ run?.rows.length ?? 0 }}). Ground contact time, vertical oscillation and step length come from the watch (with an HRM-Pro / running pod where needed) and sync through intervals.icu.
        </p>
      </UiCard>
      <template v-else>
        <p class="text-[12.5px] text-mute leading-snug max-w-3xl">
          {{ run!.rows.length }} runs with dynamics since {{ run!.dynamicsSince ? dateLabel(run!.dynamicsSince) : '—' }}. Values at your typical <span class="font-mono text-ink">{{ formatPace(refPace) }}/km</span>, and the shift in the last 4 weeks vs the 8 before <em>after removing the effect of pace</em>, so running faster doesn't read as better form.
        </p>
        <div class="grid grid-cols-2 md:grid-cols-5 gap-3">
          <UiCard v-for="t in tiles" :key="t.key" tight padding="p-4">
            <div :class="cap" :title="t.hint">{{ t.label }}</div>
            <div class="mt-1.5 font-display font-extrabold text-[26px] leading-none tnum">{{ fmt(t.at, t.dec) }}<span class="text-[11px] font-mono text-mute-2 ml-1">{{ t.unit }}</span></div>
            <div v-if="t.shift !== null" class="mt-2 text-[11.5px] font-mono tnum" :style="{ color: TONE[t.tone] }">
              {{ signed(t.shift, t.dec === 0 ? 1 : t.dec + 1) }} {{ t.unit }} <span class="text-mute-2">vs before</span>
            </div>
            <div v-else class="mt-2 text-[11px] text-mute-2">too few recent runs</div>
            <div class="mt-0.5 text-[11px] font-mono text-mute-2">{{ t.nRecent }} / {{ t.nPrev }} runs · pace explains {{ Math.round(t.r2 * 100) }}%</div>
          </UiCard>
        </div>

        <div class="grid gap-3 lg:grid-cols-2">
          <UiCard tight padding="p-4">
            <div :class="cap">Ground contact vs pace</div>
            <p class="text-[11.5px] text-mute-2 mb-2">Each dot is a run; bright = last 4 weeks; dashed = your own pace trend. Dots below the line are better than usual for that pace.</p>
            <ClientOnly>
              <TechniqueChart :points="gctScatter.pts" mode="scatter" :fit="gctScatter.fit" unit="ms" :x-format="paceX" invert desc="Ground contact time against pace" />
              <template #fallback><div class="h-[150px]" /></template>
            </ClientOnly>
          </UiCard>
          <UiCard tight padding="p-4">
            <div :class="cap">Ground contact at same pace · weekly</div>
            <p class="text-[11.5px] text-mute-2 mb-2">Difference from your pace trend (0 = typical). Falling is better.</p>
            <ClientOnly>
              <TechniqueChart :points="weekly('gctRes')" unit="ms" :dec="0" :ref-y="0" invert desc="Weekly ground contact residual" />
              <template #fallback><div class="h-[150px]" /></template>
            </ClientOnly>
          </UiCard>
          <UiCard tight padding="p-4">
            <div :class="cap">Vertical oscillation at same pace · weekly</div>
            <p class="text-[11.5px] text-mute-2 mb-2">Difference from your pace trend, mm. Falling is better.</p>
            <ClientOnly>
              <TechniqueChart :points="weekly('voRes')" unit="mm" :dec="1" :ref-y="0" invert desc="Weekly vertical oscillation residual" />
              <template #fallback><div class="h-[150px]" /></template>
            </ClientOnly>
          </UiCard>
          <UiCard tight padding="p-4">
            <div :class="cap">Cadence · weekly average</div>
            <p class="text-[11.5px] text-mute-2 mb-2">Raw average, spm (pace mix affects it).</p>
            <ClientOnly>
              <TechniqueChart :points="weekly('cadence')" unit="spm" desc="Weekly cadence" />
              <template #fallback><div class="h-[150px]" /></template>
            </ClientOnly>
          </UiCard>
          <UiCard tight padding="p-4">
            <div :class="cap">Running economy · power per speed</div>
            <p class="text-[11.5px] text-mute-2 mb-2">Watch run power ÷ speed, J/m. Lower = fewer watts for the same speed.</p>
            <ClientOnly>
              <TechniqueChart :points="weekly('cost')" unit="J/m" :dec="0" invert desc="Weekly running economy" />
              <template #fallback><div class="h-[150px]" /></template>
            </ClientOnly>
          </UiCard>
          <UiCard tight padding="p-4">
            <div :class="cap">Aerobic efficiency · weekly</div>
            <p class="text-[11.5px] text-mute-2 mb-2">Grade-adjusted speed per heartbeat (m/min per bpm). Heat and fatigue move it too.</p>
            <ClientOnly>
              <TechniqueChart :points="weekly('ef')" unit="" :dec="2" desc="Weekly efficiency factor" />
              <template #fallback><div class="h-[150px]" /></template>
            </ClientOnly>
          </UiCard>
        </div>

        <div v-if="run!.balance" class="text-[12.5px] text-mute leading-snug">
          <span :class="cap">Left / right balance</span>
          <span class="font-mono tnum text-ink ml-2">{{ fmt(run!.balance.meanPct, 1) }} / {{ fmt(100 - run!.balance.meanPct, 1) }}</span>
          <span class="ml-2">over {{ run!.balance.n }} runs, run-to-run ±{{ run!.balance.sdPct }} pts</span>
        </div>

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
          <p class="text-[11px] text-mute-2 mt-2">Positive ground contact and negative step length mean the legs are tiring. Read with pace: a faster finish shortens contact on its own.</p>
        </UiCard>
      </template>
    </section>

    <!-- Swim -->
    <section class="space-y-4">
      <UiMonoLabel>Swim technique</UiMonoLabel>
      <UiCard v-if="swimRows.length < 4" padding="p-6">
        <p class="text-[13px] text-mute leading-relaxed">Needs a few pool swims that logged strokes (drill-mode sets carry no stroke counts).</p>
      </UiCard>
      <div v-else class="grid gap-3 lg:grid-cols-3">
        <UiCard tight padding="p-4">
          <div :class="cap">Freestyle strokes per 50 m</div>
          <p class="text-[11.5px] text-mute-2 mb-2">Lower at the same pace = longer, more efficient stroke.</p>
          <ClientOnly><TechniqueChart :points="swimPts('strokesPer50')" :dec="1" invert desc="Strokes per 50 metres" /><template #fallback><div class="h-[150px]" /></template></ClientOnly>
        </UiCard>
        <UiCard tight padding="p-4">
          <div :class="cap">Distance per stroke</div>
          <p class="text-[11.5px] text-mute-2 mb-2">Metres gained per arm cycle.</p>
          <ClientOnly><TechniqueChart :points="swimPts('strokeLengthM')" unit="m" :dec="2" desc="Distance per stroke" /><template #fallback><div class="h-[150px]" /></template></ClientOnly>
        </UiCard>
        <UiCard tight padding="p-4">
          <div :class="cap">SWOLF per 50 m</div>
          <p class="text-[11.5px] text-mute-2 mb-2">Strokes + seconds. Compare at similar pace only.</p>
          <ClientOnly><TechniqueChart :points="swimPts('swolf50')" invert desc="SWOLF per 50 metres" /><template #fallback><div class="h-[150px]" /></template></ClientOnly>
        </UiCard>
      </div>
    </section>

    <!-- Training effect + sweat -->
    <section class="space-y-4">
      <UiMonoLabel>Training effect &amp; heat</UiMonoLabel>
      <div class="grid gap-3 lg:grid-cols-3">
        <UiCard tight padding="p-4">
          <div :class="cap">Aerobic training effect · weekly mean</div>
          <p class="text-[11.5px] text-mute-2 mb-2">Garmin's 0–5 score per session. 3 = maintaining, 4 = improving, 5 = overreaching.</p>
          <ClientOnly><TechniqueChart :points="tePts('teAerobic')" :dec="1" desc="Weekly aerobic training effect" /><template #fallback><div class="h-[150px]" /></template></ClientOnly>
        </UiCard>
        <UiCard tight padding="p-4">
          <div :class="cap">Anaerobic training effect · weekly mean</div>
          <p class="text-[11.5px] text-mute-2 mb-2">How much high-intensity work the week held.</p>
          <ClientOnly><TechniqueChart :points="tePts('teAnaerobic')" :dec="1" desc="Weekly anaerobic training effect" /><template #fallback><div class="h-[150px]" /></template></ClientOnly>
        </UiCard>
        <UiCard tight padding="p-4">
          <div :class="cap">Sweat rate vs temperature</div>
          <p class="text-[11.5px] text-mute-2 mb-2">Garmin estimate, mL per hour. Median {{ data.sweat.medianMlPerHour ? Math.round(data.sweat.medianMlPerHour) : '—' }} mL/h. Use it to size fluids by heat.</p>
          <ClientOnly><TechniqueChart :points="sweatPts" mode="scatter" unit="mL/h" :x-format="(x) => `${Math.round(x)}°`" desc="Sweat rate against temperature" /><template #fallback><div class="h-[150px]" /></template></ClientOnly>
        </UiCard>
      </div>
    </section>
  </div>
</template>
