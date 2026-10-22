<script setup lang="ts">
/**
 * Season — the "river": one zoomable timeline from plan start to the A-race.
 * This page owns data loading, layer chips, the load/time metric and the
 * selected day; the chart itself lives in SeasonRiver.
 */
import type { SeasonResponse } from '~~/server/services/season/types'
import type { SeasonLayers, SeasonMetric, SeasonSelection } from '~/components/season/scale'
import { fmtDate } from '~/components/season/scale'

definePageMeta({ middleware: 'auth' })

const api = useApi()
const data = ref<SeasonResponse | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    data.value = await api<SeasonResponse>('/api/season')
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : 'Failed to load the season.'
  } finally {
    loading.value = false
  }
}
await load()

const layers = ref<SeasonLayers>({
  phases: true,
  races: true,
  plan: true,
  actual: true,
  ctl: true,
  atl: false,
  tsb: false,
  wellness: true,
  markers: true,
})
const LAYER_CHIPS: Array<{ key: keyof SeasonLayers; label: string }> = [
  { key: 'phases', label: 'Phases' },
  { key: 'races', label: 'Races' },
  { key: 'plan', label: 'Planned' },
  { key: 'actual', label: 'Actual' },
  { key: 'ctl', label: 'CTL' },
  { key: 'atl', label: 'ATL' },
  { key: 'tsb', label: 'TSB' },
  { key: 'wellness', label: 'HRV' },
  { key: 'markers', label: 'Tests' },
]
const metric = ref<SeasonMetric>('load')
const selected = ref<SeasonSelection | null>(null)

const daysToRace = computed(() => {
  const r = data.value?.targetRace
  if (!r || !data.value) return null
  return Math.round((Date.parse(`${r.date}T00:00:00Z`) - Date.parse(`${data.value.today}T00:00:00Z`)) / 86_400_000)
})
const fit = computed(() => data.value?.fitness)
const num = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Math.round(v).toString())
</script>

<template>
  <div class="pt-3 pb-2 text-[11px] font-mono uppercase tracking-mono flex items-center justify-between text-mute-2">
    <span>TriPlan / Season</span>
    <span v-if="loading" class="flex items-center gap-1.5">
      <span class="w-1.5 h-1.5 rounded-full pulse bg-accent" />
      Loading
    </span>
  </div>

  <header class="pt-3 pb-4 flex flex-wrap items-end justify-between gap-3">
    <div>
      <UiMonoLabel class="mb-1.5">Season river</UiMonoLabel>
      <h1 class="font-display font-extrabold text-[32px] md:text-[44px] leading-[0.92] tracking-tight">
        The road to race day.
      </h1>
      <p v-if="data?.targetRace" class="mt-2 text-[12.5px] text-mute font-mono">
        {{ data.targetRace.name }} · {{ fmtDate(data.targetRace.date, { day: 'numeric', month: 'short', year: 'numeric' }) }}
        <template v-if="daysToRace !== null && daysToRace >= 0"> · {{ daysToRace }} days out</template>
      </p>
    </div>
    <div v-if="fit" class="flex gap-4 font-mono text-[11px] text-mute tnum">
      <div>CTL <span class="text-ink text-[16px]">{{ num(fit.ctlNow) }}</span></div>
      <div>TSB <span class="text-ink text-[16px]">{{ num(fit.tsbNow) }}</span></div>
      <div v-if="fit.projectedEndCtl !== null">Race CTL <span class="text-accent text-[16px]">{{ num(fit.projectedEndCtl) }}</span></div>
    </div>
  </header>

  <UiCard v-if="error" padding="p-8">
    <div class="text-center">
      <UiChipLabel tone="warn" dot class="mb-3">Couldn't load the season</UiChipLabel>
      <p class="text-[13px] text-mute mb-4">{{ error }}</p>
      <button type="button" class="px-4 py-2 rounded-card-tight bg-ink text-bg text-[11px] font-mono uppercase tracking-mono" :disabled="loading" @click="load">Retry</button>
    </div>
  </UiCard>

  <template v-else-if="data">
    <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Layers">
        <button
          v-for="c in LAYER_CHIPS"
          :key="c.key"
          type="button"
          class="px-2.5 py-1 rounded-full border text-[11px] font-mono uppercase tracking-mono transition"
          :class="layers[c.key] ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink'"
          :aria-pressed="layers[c.key]"
          @click="layers[c.key] = !layers[c.key]"
        >
          {{ c.label }}
        </button>
      </div>
      <div class="flex items-center gap-2">
        <div class="card-tight inline-flex p-0.5 shadow-soft">
          <button
            v-for="m in ['load', 'time'] as const"
            :key="m"
            type="button"
            class="px-2.5 py-1 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
            :class="metric === m ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
            @click="metric = m"
          >
            {{ m }}
          </button>
        </div>
      </div>
    </div>

    <!-- Single column until a day is selected, so the river uses the full width. -->
    <div class="grid gap-4 items-start" :class="selected ? 'lg:grid-cols-[minmax(0,1fr)_320px]' : ''">
      <UiCard padding="p-3 md:p-4" class="min-w-0">
        <SeasonRiver :data="data" :layers="layers" :metric="metric" :selected="selected" @select="selected = $event" />
        <p class="mt-2 text-[11px] font-mono text-mute-2">
          Scroll or pinch to zoom, drag to pan, ← → to move, + − to zoom. Click a day for its sessions.
        </p>
      </UiCard>
      <SeasonDayPanel v-if="selected" :data="data" :selection="selected" @close="selected = null" />
    </div>
  </template>
</template>
