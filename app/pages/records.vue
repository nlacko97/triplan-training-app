<script setup lang="ts">
/**
 * PR wall — season-best and all-time-best cards with quarterly progression.
 * Data: GET /api/stats/records (intervals.icu power/pace curves + activities).
 */
import type { RecordCategory, RecordsResponse } from '~~/server/services/records/types'

definePageMeta({ middleware: 'auth' })

const api = useApi()
const data = ref<RecordsResponse | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const scope = ref<'season' | 'all-time'>('season')

async function load(fresh = false) {
  loading.value = true
  error.value = null
  try {
    data.value = await api<RecordsResponse>('/api/stats/records', { query: fresh ? { fresh: 1 } : {} })
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : 'Failed to load records.'
  } finally {
    loading.value = false
  }
}
await load()

const GROUPS: Array<{ key: RecordCategory; label: string }> = [
  { key: 'bike', label: 'Bike' },
  { key: 'run', label: 'Run' },
  { key: 'swim', label: 'Swim' },
  { key: 'volume', label: 'Volume' },
  { key: 'fitness', label: 'Fitness' },
]

const groups = computed(() =>
  GROUPS.map((g) => ({ ...g, cards: (data.value?.records ?? []).filter((c) => c.category === g.key) })).filter(
    (g) => g.cards.length,
  ),
)
// A longest-ride card lives in the bike group alongside the power bests, etc.

const newCount = computed(() => (data.value?.records ?? []).filter((c) => c.badges.includes('new-this-week')).length)
const degraded = computed(() => !!data.value && Object.values(data.value.curves).some((v) => v === 'unavailable'))

useHead({ title: 'Records' })
</script>

<template>
  <header class="pt-5 pb-5 flex items-end justify-between gap-3 flex-wrap">
    <div>
      <UiMonoLabel class="mb-2">Personal bests</UiMonoLabel>
      <h1 class="font-display font-extrabold text-[28px] md:text-[34px] leading-[1] tracking-tight">Records</h1>
      <p v-if="data" class="mt-2 text-[13px] text-mute">
        {{ data.season.label }} season vs all-time<template v-if="newCount">
          · {{ newCount }} new this week</template>
      </p>
    </div>
    <div class="flex items-center gap-2">
      <div role="group" aria-label="Record scope" class="flex rounded-card-tight border border-line p-0.5">
        <button
          v-for="s in (['season', 'all-time'] as const)"
          :key="s"
          type="button"
          :aria-pressed="scope === s"
          class="px-3 py-1.5 rounded-[12px] text-[12.5px] font-medium"
          :class="scope === s ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          @click="scope = s"
        >
          {{ s === 'season' ? 'Season' : 'All-time' }}
        </button>
      </div>
      <button
        type="button"
        class="px-3 py-2 rounded-card-tight border border-line text-[12.5px] text-mute hover:text-ink disabled:opacity-50"
        :disabled="loading"
        @click="load(true)"
      >
        {{ loading ? 'Loading…' : 'Refresh' }}
      </button>
    </div>
  </header>

  <UiCard v-if="error" tight class="mb-4 text-[13px] text-danger" role="alert">{{ error }}</UiCard>
  <UiCard v-else-if="!data && loading" tight class="text-[13px] text-mute">Loading records…</UiCard>

  <template v-if="data">
    <UiCard v-if="degraded" tight padding="p-3" class="mb-4 text-[12.5px] text-mute">
      intervals.icu best-effort curves were not reachable for some sports; those cards show whole-activity
      estimates instead.
    </UiCard>

    <section v-for="g in groups" :key="g.key" class="mb-8">
      <UiSectionHeader :eyebrow="`${g.cards.length} records`" :title="g.label" size="sm" class="mb-3" />
      <div class="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <RecordsRecordCard
          v-for="c in g.cards"
          :key="c.id"
          :card="c"
          :scope="scope"
          :season-label="data.season.label"
        />
      </div>
    </section>
  </template>
</template>
