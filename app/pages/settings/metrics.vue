<script setup lang="ts">
import type { AthleteMetricsInput } from '~~/shared/schemas/metrics'
import type { DerivedZones } from '~~/shared/schemas/zones'
import { formatZoneBoundary } from '~~/shared/schemas/zones'

definePageMeta({ middleware: 'auth' })

// Cached across navigation: a return visit shows the form at once while it refreshes.
const metrics = usePageCache<AthleteMetricsInput>('metrics:metrics', () => ({}))
const zones = usePageCache<DerivedZones>('metrics:zones', () => ({ power: null, pace: null, hr: null }))
const saving = ref(false)
const error = ref<string | null>(null)
const saved = ref(false)
/** The form copies `initial` once, so it waits for the first load (skeleton until then)... */
const loaded = usePageCache('metrics:loaded', () => false)
/** ...and is re-mounted when a refresh brings different values than the cached ones it showed. */
const formKey = ref(0)

const api = useApi()
async function load() {
  const data = await api<{ metrics: AthleteMetricsInput; zones: DerivedZones }>('/api/metrics')
  if (loaded.value && JSON.stringify(data.metrics) !== JSON.stringify(metrics.value)) formKey.value++
  metrics.value = data.metrics
  zones.value = data.zones
  loaded.value = true
}
// Never awaited: the page shows at once and the form fills in.
load().catch((e) => (error.value = e instanceof Error ? e.message : 'Failed to load metrics.'))

async function save(data: AthleteMetricsInput) {
  error.value = null
  saved.value = false
  saving.value = true
  try {
    const res = await api<{ metrics: AthleteMetricsInput; zones: DerivedZones }>(
      '/api/metrics',
      { method: 'PUT', body: data },
    )
    metrics.value = res.metrics
    zones.value = res.zones
    saved.value = true
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Save failed.'
  } finally {
    saving.value = false
  }
}

function formatBand(low: number, high: number, unit: 'watts' | 'bpm' | 'pace') {
  const l = formatZoneBoundary(low, unit)
  const h = formatZoneBoundary(high, unit)
  return `${l} – ${h}`
}
</script>

<template>
  <SettingsHeader title="Metrics & zones" subtitle="Save FTP, threshold pace, max HR — zones recompute on save." />

  <ThresholdsThresholdPanel @applied="load" />

  <div v-if="!loaded && !error" class="space-y-3" role="status" aria-label="Loading metrics">
    <UiSkeleton class="h-[320px]" />
  </div>
  <FormsMetricsForm
    v-else-if="loaded"
    :key="formKey"
    :initial="metrics"
    submit-label="Save"
    :saving="saving"
    @submit="save"
  />

  <p v-if="error" class="text-[12.5px] text-warn font-mono mt-3">{{ error }}</p>
  <p v-if="saved" class="text-[12.5px] text-positive font-mono mt-3">Saved — zones refreshed.</p>

  <!-- Derived zones -->
  <section v-if="loaded" class="mt-10">
    <UiMonoLabel class="mb-3">Derived zones</UiMonoLabel>

    <div class="space-y-4">
      <UiCard tight>
        <div class="flex items-center justify-between mb-3">
          <div class="font-display font-bold text-[18px]">Power</div>
          <UiMonoLabel tone="mute-2">Watts</UiMonoLabel>
        </div>
        <div v-if="zones.power" class="space-y-1.5">
          <div
            v-for="z in zones.power"
            :key="z.name"
            class="flex items-baseline justify-between text-[12.5px] py-1 border-b border-line last:border-b-0"
          >
            <span class="text-mute">{{ z.name }}</span>
            <span class="font-mono">{{ formatBand(z.low, z.high, 'watts') }}</span>
          </div>
        </div>
        <p v-else class="text-[12.5px] text-mute-2 font-mono">Set FTP to see power zones.</p>
      </UiCard>

      <UiCard tight>
        <div class="flex items-center justify-between mb-3">
          <div class="font-display font-bold text-[18px]">Run pace</div>
          <UiMonoLabel tone="mute-2">min/km</UiMonoLabel>
        </div>
        <div v-if="zones.pace" class="space-y-1.5">
          <div
            v-for="z in zones.pace"
            :key="z.name"
            class="flex items-baseline justify-between text-[12.5px] py-1 border-b border-line last:border-b-0"
          >
            <span class="text-mute">{{ z.name }}</span>
            <span class="font-mono">{{ formatBand(z.low, z.high, 'pace') }}</span>
          </div>
        </div>
        <p v-else class="text-[12.5px] text-mute-2 font-mono">Set threshold pace to see run zones.</p>
      </UiCard>

      <UiCard tight>
        <div class="flex items-center justify-between mb-3">
          <div class="font-display font-bold text-[18px]">Heart rate</div>
          <UiMonoLabel tone="mute-2">bpm</UiMonoLabel>
        </div>
        <div v-if="zones.hr" class="space-y-1.5">
          <div
            v-for="z in zones.hr"
            :key="z.name"
            class="flex items-baseline justify-between text-[12.5px] py-1 border-b border-line last:border-b-0"
          >
            <span class="text-mute">{{ z.name }}</span>
            <span class="font-mono">{{ formatBand(z.low, z.high, 'bpm') }}</span>
          </div>
        </div>
        <p v-else class="text-[12.5px] text-mute-2 font-mono">Set max HR to see HR zones.</p>
      </UiCard>
    </div>
  </section>
</template>
