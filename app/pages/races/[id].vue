<script setup lang="ts">
import type { PredictionResponse, ScenarioKey } from '~~/server/services/predictor/types'
import { hms, pace, signed } from '~/components/races/format'
import { raceDistanceLabel } from '~~/shared/schemas/race'

definePageMeta({ middleware: 'auth' })

const route = useRoute()
const api = useApi()
const { confirm } = useConfirm()
const raceId = Number(route.params.id)

type Field = { key: string; label: string; unit: string; step: number }
const FIELDS: Field[] = [
  { key: 'ftpWatts', label: 'FTP', unit: 'W', step: 1 },
  { key: 'cda', label: 'CdA (in aero)', unit: 'm²', step: 0.005 },
  { key: 'runThresholdSecPerKm', label: 'Run threshold', unit: 's/km', step: 1 },
  { key: 'cssSecPer100m', label: 'CSS', unit: 's/100m', step: 1 },
  { key: 'temperatureC', label: 'Temperature', unit: '°C', step: 1 },
  { key: 'ctl', label: 'Race-day CTL', unit: '', step: 1 },
  { key: 'bikeIf', label: 'Pin bike IF', unit: '', step: 0.01 },
]
const overrides = reactive<Record<string, string>>({})
const wetsuit = ref<'auto' | 'on' | 'off'>('auto')
const calibrate = ref(true)
const loading = ref(false)
const error = ref<string | null>(null)
// The default prediction is cached per race: a return visit shows it at once while it refreshes.
const defaultPrediction = usePageCache<PredictionResponse | null>(`races:prediction:${raceId}`, () => null)
const data = ref<PredictionResponse | null>(defaultPrediction.value)
const scenario = ref<ScenarioKey>('likely')
const pushing = ref(false)
const pushMsg = ref<string | null>(null)

function query() {
  const q: Record<string, string | number | boolean> = {}
  for (const f of FIELDS) {
    const v = overrides[f.key]
    if (v !== undefined && v !== '' && Number.isFinite(Number(v))) q[f.key] = Number(v)
  }
  if (wetsuit.value !== 'auto') q.wetsuit = wetsuit.value === 'on'
  if (!calibrate.value) q.applyCalibration = false
  return q
}

async function load() {
  loading.value = true
  error.value = null
  try {
    const q = query()
    data.value = await api<PredictionResponse>(`/api/races/${raceId}/prediction`, { query: q })
    if (Object.keys(q).length === 0) defaultPrediction.value = data.value
  } catch (e) {
    const err = e as { statusMessage?: string; data?: { statusMessage?: string } }
    error.value = err?.data?.statusMessage ?? err?.statusMessage ?? (e instanceof Error ? e.message : 'Could not load prediction.')
  } finally {
    loading.value = false
  }
}
// Never awaited: the page shows at once (skeleton) and the prediction fills in.
load()

function reset() {
  for (const k of Object.keys(overrides)) delete overrides[k]
  wetsuit.value = 'auto'
  calibrate.value = true
  load()
}

const pred = computed(() => data.value?.scenarios[scenario.value] ?? null)
const dateLabel = computed(() =>
  data.value ? new Date(data.value.race.raceDate).toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' }) : '',
)
const bikeSeries = computed(() => (pred.value?.bike.segments ?? []).map((s) => [(s.startM + s.endM) / 2, s.powerW] as [number, number]))
const runSeries = computed(() => (pred.value?.run.kms ?? []).map((k) => [k.startM + k.lengthM / 2, k.paceSecPerKm] as [number, number]))
const inputValue = (key: string): string => {
  const v = (data.value?.inputs as unknown as Record<string, number | null> | undefined)?.[key]
  return v === null || v === undefined ? '' : String(Math.round(v * 1000) / 1000)
}

const sections = computed(() => pred.value?.bike.sections ?? [])

async function pushPlan() {
  if (!data.value) return
  const ok = await confirm({
    title: 'Push race pacing plan?',
    message:
      `Sends the "${scenarioLabel(scenario.value === 'likely' ? 'likely' : 'likely')}" bike and run pacing plans for ${data.value.race.name} to your intervals.icu calendar on ${data.value.race.raceDate}, ` +
      'where the Garmin relay can pick them up. Re-pushing updates the same workouts.',
    confirmLabel: 'Push to intervals.icu',
  })
  if (!ok) return
  pushing.value = true
  pushMsg.value = null
  try {
    const q = query()
    const res = await api<{ pushed: Array<{ name: string }> }>(`/api/races/${raceId}/push-plan`, {
      method: 'POST',
      body: { settings: q },
    })
    pushMsg.value = `Pushed ${res.pushed.length} workouts.`
  } catch (e) {
    const err = e as { statusMessage?: string; data?: { statusMessage?: string } }
    pushMsg.value = err?.data?.statusMessage ?? err?.statusMessage ?? 'Push failed.'
  } finally {
    pushing.value = false
  }
}

const scenarioLabel = (k: string) => k.charAt(0).toUpperCase() + k.slice(1)
</script>

<template>
  <header class="pt-5 pb-5">
    <NuxtLink to="/races" class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition">
      &larr; Races
    </NuxtLink>
    <template v-if="data">
      <UiMonoLabel class="mt-3 mb-2">{{ raceDistanceLabel(data.race.distance, { swimKm: data.inputs.swimM / 1000, bikeKm: data.inputs.bikeM / 1000, runKm: data.inputs.runM / 1000 }) }} · {{ dateLabel }}<span v-if="data.race.location"> · {{ data.race.location }}</span></UiMonoLabel>
      <h1 class="font-display font-extrabold text-[28px] md:text-[34px] leading-[1] tracking-tight">{{ data.race.name }}</h1>
    </template>
  </header>

  <p v-if="error" class="text-[13px] text-warn font-mono py-6">{{ error }}</p>

  <template v-else-if="data && pred">
    <!-- Headline + range -->
    <UiCard class="mb-4">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <UiMonoLabel class="mb-2">{{ data.isPast ? 'Model total (back-test)' : 'Predicted finish' }}</UiMonoLabel>
          <div class="font-display font-extrabold text-[44px] md:text-[56px] leading-none tabular-nums">
            {{ hms(data.scenarios.likely.totalSec) }}
          </div>
          <div class="text-[12px] font-mono text-mute mt-2">
            Range {{ hms(data.scenarios.optimistic.totalSec) }} to {{ hms(data.scenarios.conservative.totalSec) }}
          </div>
        </div>
        <div class="flex gap-1.5" role="tablist" aria-label="Scenario">
          <button
            v-for="k in (['optimistic', 'likely', 'conservative'] as ScenarioKey[])"
            :key="k"
            type="button"
            role="tab"
            :aria-selected="scenario === k"
            class="px-3 py-1.5 rounded-card-tight text-[12px] font-mono uppercase tracking-mono border transition"
            :class="scenario === k ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink'"
            @click="scenario = k"
          >
            {{ k }}
          </button>
        </div>
      </div>
      <ul v-if="data.warnings.length" class="mt-4 space-y-1">
        <li v-for="w in data.warnings" :key="w" class="text-[12px] text-warn">{{ w }}</li>
      </ul>
    </UiCard>

    <!-- Inputs / what-if -->
    <UiCard tight class="mb-4">
      <div class="flex items-center justify-between mb-3">
        <UiMonoLabel>Inputs and what-if</UiMonoLabel>
        <button type="button" class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition" @click="reset">
          Reset
        </button>
      </div>
      <form class="grid grid-cols-2 md:grid-cols-4 gap-3" @submit.prevent="load">
        <label v-for="f in FIELDS" :key="f.key" class="block">
          <span class="block text-[11px] font-mono uppercase tracking-mono text-mute mb-1">{{ f.label }} {{ f.unit }}</span>
          <input
            v-model="overrides[f.key]"
            type="number"
            inputmode="decimal"
            :step="f.step"
            :placeholder="inputValue(f.key)"
            class="w-full px-2.5 py-2 rounded-card-tight bg-surface border border-line text-[13px] font-mono tabular-nums"
          />
        </label>
        <label class="block">
          <span class="block text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Wetsuit</span>
          <select v-model="wetsuit" class="w-full px-2.5 py-2 rounded-card-tight bg-surface border border-line text-[13px]">
            <option value="auto">Yes (default)</option>
            <option value="on">Yes</option>
            <option value="off">No</option>
          </select>
        </label>
        <label class="flex items-center gap-2 col-span-2 text-[12.5px]">
          <input v-model="calibrate" type="checkbox" class="accent-[var(--accent)]" />
          Apply calibration from past races
        </label>
        <div class="col-span-2 md:col-span-4 flex items-center gap-3">
          <button type="submit" class="px-4 py-2 rounded-card-tight font-medium text-sm bg-ink text-bg" :disabled="loading">
            {{ loading ? 'Calculating...' : 'Recalculate' }}
          </button>
          <span class="text-[11px] font-mono text-mute">
            FTP {{ data.provenance.ftp }} · run threshold {{ data.provenance.runThreshold }} · CTL {{ Math.round(data.inputs.ctl) }} ({{ data.provenance.ctl }}) · durability {{ data.provenance.durability }}
          </span>
        </div>
      </form>
    </UiCard>

    <!-- Splits -->
    <UiCard class="mb-4">
      <UiSectionHeader eyebrow="Splits" :title="`${scenarioLabel(scenario)} plan`" size="sm" class="mb-3" />
      <div class="overflow-x-auto">
        <RacesRaceSplitTable :pred="pred" :swim-m="data.inputs.swimM" :bike-m="data.inputs.bikeM" :run-m="data.inputs.runM" />
      </div>
    </UiCard>

    <!-- Bike pacing -->
    <UiCard v-if="data.inputs.bikeM > 0" class="mb-4">
      <UiSectionHeader eyebrow="Bike" title="Power plan" size="sm" class="mb-3" />
      <RacesRacePacingChart leg="bike" :profile="data.courses.bike" :series="bikeSeries" :total-m="data.inputs.bikeM" />
      <div class="mt-3 border-t border-line pt-3">
        <RacesRaceCoursePanel :race-id="raceId" leg="bike" :profile="data.courses.bike" @updated="load" />
      </div>
      <div v-if="sections.length" class="mt-4 overflow-x-auto">
        <table class="w-full text-[12.5px] min-w-[420px]">
          <thead>
            <tr class="text-left text-[11px] font-mono uppercase tracking-mono text-mute">
              <th class="py-1 pr-3 font-normal">Section</th>
              <th class="py-1 pr-3 font-normal">Type</th>
              <th class="py-1 pr-3 font-normal">Grade</th>
              <th class="py-1 pr-3 font-normal">Target</th>
              <th class="py-1 font-normal">Time</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(s, i) in sections" :key="i" class="border-t border-line">
              <td class="py-1.5 pr-3 font-mono tabular-nums">{{ (s.startM / 1000).toFixed(1) }}-{{ (s.endM / 1000).toFixed(1) }} km</td>
              <td class="py-1.5 pr-3">{{ s.kind }}</td>
              <td class="py-1.5 pr-3 font-mono tabular-nums">{{ s.gradePct.toFixed(1) }} %</td>
              <td class="py-1.5 pr-3 font-mono tabular-nums">{{ Math.round(s.target) }} W</td>
              <td class="py-1.5 font-mono tabular-nums text-mute">{{ hms(s.timeSec, { short: true }) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </UiCard>

    <!-- Run pacing -->
    <UiCard v-if="data.inputs.runM > 0" class="mb-4">
      <UiSectionHeader eyebrow="Run" title="Pace plan" size="sm" class="mb-3" />
      <RacesRacePacingChart leg="run" :profile="data.courses.run" :series="runSeries" :total-m="data.inputs.runM" />
      <div class="mt-3 border-t border-line pt-3">
        <RacesRaceCoursePanel :race-id="raceId" leg="run" :profile="data.courses.run" @updated="load" />
      </div>
      <div class="mt-4 overflow-x-auto">
        <table class="w-full text-[12.5px]">
          <thead>
            <tr class="text-left text-[11px] font-mono uppercase tracking-mono text-mute">
              <th class="py-1 pr-3 font-normal">Km</th>
              <th class="py-1 pr-3 font-normal">Grade</th>
              <th class="py-1 pr-3 font-normal">Pace</th>
              <th class="py-1 font-normal">Elapsed</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="k in pred.run.kms" :key="k.km" class="border-t border-line">
              <td class="py-1 pr-3 font-mono">{{ k.km }}</td>
              <td class="py-1 pr-3 font-mono tabular-nums">{{ k.gradePct.toFixed(1) }} %</td>
              <td class="py-1 pr-3 font-mono tabular-nums">{{ pace(k.paceSecPerKm) }}</td>
              <td class="py-1 font-mono tabular-nums text-mute">{{ hms(k.cumTimeSec) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </UiCard>

    <!-- Fuel -->
    <UiCard class="mb-4">
      <UiSectionHeader eyebrow="Fuelling" title="Per hour" size="sm" class="mb-3" />
      <RacesRaceFuelTable :fuel="data.fuel" />
    </UiCard>

    <!-- Sensitivity -->
    <UiCard class="mb-4">
      <UiSectionHeader eyebrow="Sensitivity" title="What buys the most time" size="sm" class="mb-3" />
      <ul class="space-y-2">
        <li v-for="s in data.sensitivity" :key="s.key" class="flex items-center justify-between gap-3 text-[13px]">
          <span>{{ s.label }}</span>
          <span class="font-mono tabular-nums text-positive">{{ signed(-s.savedSec) }} ({{ Math.round(s.savedSec) }} s)</span>
        </li>
      </ul>
    </UiCard>

    <!-- Back-test -->
    <UiCard v-if="data.backtest.length" class="mb-4">
      <UiSectionHeader eyebrow="Back-test" title="Model vs real races" size="sm" class="mb-3" />
      <RacesRaceBacktest :rows="data.backtest" :current-id="raceId" />
      <p class="text-[11.5px] text-mute mt-3">
        Calibration factors now applied:
        swim {{ data.calibration.factors.swim.toFixed(3) }}, bike {{ data.calibration.factors.bike.toFixed(3) }}, run {{ data.calibration.factors.run.toFixed(3) }}
        <span v-if="!data.calibration.applied">(switched off)</span>
        <span v-if="data.calibration.basedOn.length"> · from {{ data.calibration.basedOn.join(', ') }}</span>
      </p>
    </UiCard>

    <!-- Push -->
    <UiCard v-if="!data.isPast" tight class="mb-8">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <UiMonoLabel class="mb-1">Garmin</UiMonoLabel>
          <p class="text-[12.5px] text-mute">Push the bike and run pacing plans to intervals.icu as structured workouts on race day.</p>
          <p v-if="pushMsg" class="text-[12px] font-mono mt-1">{{ pushMsg }}</p>
        </div>
        <button
          type="button"
          class="px-4 py-2 rounded-card-tight font-medium text-sm border border-ink hover:bg-ink hover:text-bg transition"
          :disabled="pushing"
          @click="pushPlan"
        >
          {{ pushing ? 'Pushing...' : 'Push plan' }}
        </button>
      </div>
    </UiCard>
  </template>

  <div v-else class="space-y-4" role="status" aria-label="Loading prediction">
    <UiSkeleton :tight="false" class="h-[180px]" />
    <UiSkeleton class="h-[240px]" />
  </div>
</template>
