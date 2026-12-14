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
const river = ref<{ goLevel: (l: 'season') => void; focusRange: (from: string, to: string) => void } | null>(null)
// Cached across navigation: a return visit shows the last season at once while it refreshes.
const data = usePageCache<SeasonResponse | null>('season:data', () => null)
const loading = ref(false)
const error = ref<string | null>(null)

const HISTORY_CHIPS = [
  { label: '12w', days: 84 },
  { label: '6m', days: 183 },
  { label: '1y', days: 365 },
  { label: '2y', days: 730 },
  { label: '3y', days: 1095 },
]
const historyDays = ref(84)
const raceId = ref<number | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    data.value = await api<SeasonResponse>('/api/season', {
      query: { history: historyDays.value, race: raceId.value ?? undefined },
    })
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : 'Failed to load the season.'
  } finally {
    loading.value = false
  }
}
// Load after the page is up so navigating here is instant and a skeleton shows meanwhile.
onMounted(load)

const RACE_LEAD_DAYS = 84
function frameRace() {
  const r = data.value?.selectedRace
  if (!r || !river.value) return
  const from = new Date(Date.parse(`${r.date}T00:00:00Z`) - RACE_LEAD_DAYS * 86_400_000).toISOString().slice(0, 10)
  const to = new Date(Date.parse(`${r.date}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10)
  river.value.focusRange(from, to)
}
async function pickRace(id: number | null) {
  raceId.value = raceId.value === id ? null : id
  selected.value = null
  await load()
  await nextTick()
  if (raceId.value === null) river.value?.goLevel('season')
  else frameRace()
}
async function pickHistory(days: number) {
  if (historyDays.value === days) return
  historyDays.value = days
  selected.value = null
  await load()
  await nextTick()
  frameRace()
}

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

/** The race the header talks about: the picked one, else the season target. */
const shownRace = computed(() => data.value?.selectedRace ?? data.value?.targetRace ?? null)
const daysToRace = computed(() => {
  const r = shownRace.value
  if (!r || !data.value) return null
  return Math.round((Date.parse(`${r.date}T00:00:00Z`) - Date.parse(`${data.value.today}T00:00:00Z`)) / 86_400_000)
})
const raceCountdown = computed(() => {
  const n = daysToRace.value
  if (n === null) return ''
  return n > 0 ? `${n} days out` : n === 0 ? 'race day' : `${-n} days ago`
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
      <p v-if="shownRace" class="mt-2 text-[12.5px] text-mute font-mono">
        {{ shownRace.name }} · {{ fmtDate(shownRace.date, { day: 'numeric', month: 'short', year: 'numeric' }) }}
        · {{ raceCountdown }}
      </p>
    </div>
    <div v-if="fit" class="flex gap-4 font-mono text-[11px] text-mute tnum">
      <div><MetricTerm k="ctl">CTL</MetricTerm> <span class="text-ink text-[16px]">{{ num(fit.ctlNow) }}</span></div>
      <div><MetricTerm k="tsb">TSB</MetricTerm> <span class="text-ink text-[16px]">{{ num(fit.tsbNow) }}</span></div>
      <template v-if="data?.selectedRace">
        <div v-if="fit.selectedRaceCtl !== null">Race-day CTL <span class="text-accent text-[16px]">{{ num(fit.selectedRaceCtl) }}</span></div>
        <div v-if="fit.selectedRaceTsb !== null">TSB <span class="text-ink text-[16px]">{{ num(fit.selectedRaceTsb) }}</span></div>
      </template>
      <div v-else-if="fit.projectedEndCtl !== null" :title="fit.projectionLabel ?? undefined">
        Race-day CTL <span class="text-accent text-[16px]">{{ num(fit.projectedEndCtl) }}</span>
        <span v-if="fit.projectionLabel" class="block text-[10px] uppercase tracking-mono text-mute-2">{{ fit.projectionLabel }}</span>
      </div>
    </div>
  </header>

  <WrappedEntryLink />

  <UiCard v-if="error" padding="p-8">
    <div class="text-center">
      <UiChipLabel tone="warn" dot class="mb-3">Couldn't load the season</UiChipLabel>
      <p class="text-[13px] text-mute mb-4">{{ error }}</p>
      <button type="button" class="px-4 py-2 rounded-card-tight bg-ink text-bg text-[11px] font-mono uppercase tracking-mono" :disabled="loading" @click="load">Retry</button>
    </div>
  </UiCard>

  <div v-else-if="!data" class="space-y-3" aria-busy="true">
    <span class="sr-only">Loading the season…</span>
    <UiSkeleton class="h-10 w-2/3" />
    <UiSkeleton :tight="false" class="h-[340px]" />
  </div>

  <template v-else-if="data">
    <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Races">
        <button
          v-for="r in data.allRaces"
          :key="r.id"
          type="button"
          class="px-2.5 py-1 rounded-full border text-[11px] font-mono tracking-mono transition"
          :class="[
            r.isSelected ? 'bg-ink text-bg border-ink' : 'border-line hover:text-ink',
            !r.isSelected && r.date < data.today ? 'text-mute-2' : '',
            !r.isSelected && r.date >= data.today ? 'text-mute' : '',
          ]"
          :aria-pressed="r.isSelected"
          :title="r.isSelected ? 'Show the whole season again' : 'Frame this race'"
          @click="pickRace(r.id)"
        >
          <span v-if="r.priority" class="font-bold">{{ r.priority }}</span>
          {{ r.name }} · {{ fmtDate(r.date, { day: 'numeric', month: 'short', year: '2-digit' }) }}
        </button>
      </div>
      <div class="card-tight inline-flex p-0.5 shadow-soft" role="group" aria-label="History">
        <button
          v-for="h in HISTORY_CHIPS"
          :key="h.days"
          type="button"
          class="px-2.5 py-1 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
          :class="historyDays === h.days ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          :aria-pressed="historyDays === h.days"
          :disabled="loading"
          :title="`Show the last ${h.label}`"
          @click="pickHistory(h.days)"
        >
          {{ h.label }}
        </button>
      </div>
    </div>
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
        <SeasonRiver ref="river" :data="data" :layers="layers" :metric="metric" :selected="selected" @select="selected = $event" />
        <p class="mt-2 text-[11px] font-mono text-mute-2">
          Scroll or pinch to zoom, drag to pan, ← → to move, + − to zoom. Click a day for its sessions.
        </p>
      </UiCard>
      <SeasonDayPanel v-if="selected" :data="data" :selection="selected" @close="selected = null" />
    </div>
  </template>
</template>
