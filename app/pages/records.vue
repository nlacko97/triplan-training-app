<script setup lang="ts">
/**
 * PR wall — season-best and all-time-best cards with quarterly progression.
 * Data: GET /api/stats/records (intervals.icu or watch-file power/pace curves + activities).
 */
import type { RecordCard, RecordCategory, RecordsResponse } from '~~/server/services/records/types'

import { fmtRecordValue, fmtShortDate } from '~/components/records/format'
import { sportColor } from '~/utils/sport'

definePageMeta({ middleware: 'auth' })

const NuxtLink = resolveComponent('NuxtLink')
const api = useApi()
// Cached across navigation: a return visit shows the last records at once while they refresh.
const data = usePageCache<RecordsResponse | null>('records:data', () => null)
const loading = ref(true)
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
// The wall is built from curves and streams, so it can take a few seconds the first time:
// show the page (and a skeleton) right away instead of holding up the navigation.
onMounted(() => load())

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
const recentBests = computed(() =>
  (data.value?.records ?? [])
    .map((c) => ({ c, rec: c.allTime }))
    .filter((x): x is { c: RecordCard; rec: NonNullable<RecordCard['allTime']> } => !!x.rec?.date)
    .sort((a, b) => b.rec.date!.localeCompare(a.rec.date!))
    .slice(0, 5),
)
const seasonBestCount = computed(() => (data.value?.records ?? []).filter((c) => c.badges.includes('season-best')).length)
const allTimeCount = computed(() => (data.value?.records ?? []).filter((c) => c.badges.includes('all-time')).length)
const byCategory = (cat: RecordCategory) => (data.value?.records ?? []).filter((c) => c.category === cat)
const degraded = computed(() => !!data.value && Object.values(data.value.curves).some((v) => v === 'unavailable'))

useHead({ title: 'Records' })
</script>

<template>
  <header class="pt-5 pb-5 flex items-end justify-between gap-3 flex-wrap">
    <div>
      <UiMonoLabel class="mb-2"><MetricTerm k="personal-records">Personal bests</MetricTerm></UiMonoLabel>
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
  <div v-else-if="!data" class="space-y-4" aria-busy="true">
    <span class="sr-only">Loading records…</span>
    <UiSkeleton :tight="false" class="h-28" />
    <div class="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      <UiSkeleton v-for="n in 8" :key="n" class="h-36" />
    </div>
  </div>

  <template v-if="data">
    <UiCard v-if="degraded" tight padding="p-3" class="mb-4 text-[12.5px] text-mute">
      Best-effort curves were not available for some sports; those cards show whole-activity estimates
      instead.
    </UiCard>

    <!-- Trophy room -->
    <UiCard class="card-raised mb-6" padding="p-5 md:p-6">
      <div class="flex flex-wrap items-end gap-x-8 gap-y-4">
        <div>
          <div class="font-display font-extrabold text-[44px] md:text-[56px] leading-none tracking-tight tnum" :class="newCount ? 'text-accent' : ''">{{ newCount }}</div>
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1.5">new this week</div>
        </div>
        <div>
          <div class="font-display font-bold text-[28px] leading-none tnum">{{ seasonBestCount }}</div>
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1.5">season bests</div>
        </div>
        <div>
          <div class="font-display font-bold text-[28px] leading-none tnum">{{ allTimeCount }}</div>
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1.5">all-time bests</div>
        </div>
      </div>
      <div v-if="recentBests.length" class="mt-5 pt-4 border-t border-line">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2.5">Most recent bests</div>
        <ul class="flex gap-2.5 overflow-x-auto pb-1 -mx-1 px-1">
          <li v-for="x in recentBests" :key="x.c.id" class="shrink-0">
            <component
              :is="x.rec.activityId ? NuxtLink : 'div'"
              :to="x.rec.activityId ? `/activities/${x.rec.activityId}` : undefined"
              class="block rounded-card-tight border border-line px-3.5 py-2.5 min-w-[150px] hover:border-ink transition"
              :style="{ borderTop: `3px solid ${['bike', 'run', 'swim'].includes(x.c.category) ? sportColor(x.c.category) : 'var(--accent)'}` }"
            >
              <div class="text-[10.5px] font-mono uppercase tracking-mono text-mute">{{ x.c.label }}</div>
              <div class="font-display font-extrabold text-[20px] leading-none mt-1.5 tnum">{{ fmtRecordValue(x.c.unit, x.rec.value) }}</div>
              <div class="text-[11px] font-mono text-mute-2 mt-1.5">{{ fmtShortDate(x.rec.date) }}</div>
            </component>
          </li>
        </ul>
      </div>
    </UiCard>

    <!-- Profiles: the curve behind the cards -->
    <div class="grid gap-3 lg:grid-cols-2 mb-8">
      <RecordsProfile title="Power profile" kind="power" :cards="byCategory('bike')" :color="sportColor('bike')" :scope="scope" />
      <RecordsProfile title="Run pace profile" kind="run" :cards="byCategory('run')" :color="sportColor('run')" :scope="scope" />
    </div>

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
