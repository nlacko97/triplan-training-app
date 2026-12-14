<script setup lang="ts">
/**
 * Workout library: saved builder workouts (intervals.icu text syntax). Open
 * one to edit it, or start a new run/ride. Scheduling and pushing happen in
 * the builder.
 */
import type { ApiLibraryWorkout } from '~~/shared/schemas/workouts'
import { parseWorkout } from '~~/shared/workout/parse'
import { resolveWorkout } from '~~/shared/workout/resolve'
import { fmtDistance, fmtDuration } from '~~/shared/workout/format'

definePageMeta({ middleware: 'auth' })
useHead({ title: 'Workouts' })

const api = useApi()
const { confirm } = useConfirm()
const { settings } = useWorkoutSettings()

const { data, status, error, refresh } = useCachedAsyncData(
  'workout-library',
  () => api<{ workouts: ApiLibraryWorkout[] }>('/api/workouts'),
  {},
)
const loading = computed(() => status.value === 'idle' || status.value === 'pending')

const filter = ref<'all' | 'run' | 'bike'>('all')
const items = computed(() =>
  (data.value?.workouts ?? [])
    .filter((w) => filter.value === 'all' || w.sport === filter.value)
    .map((w) => {
      const doc = parseWorkout(w.text, { sport: w.sport, zoneCounts: settings.value?.zoneCounts[w.sport] }).doc
      const r = resolveWorkout(doc, w.sport, settings.value?.settings[w.sport] ?? {})
      return { ...w, resolved: r }
    }),
)

async function remove(w: ApiLibraryWorkout) {
  const ok = await confirm({
    title: `Delete “${w.name}”?`,
    message: 'Sessions already scheduled from it stay in your plan.',
    confirmLabel: 'Delete',
    tone: 'danger',
  })
  if (!ok) return
  await api(`/api/workouts/${w.id}`, { method: 'DELETE' })
  await refresh()
}
</script>

<template>
  <div class="max-w-[1100px] mx-auto">
    <UiSectionHeader eyebrow="Workout builder" title="Workouts" size="lg" class="mb-2">
      <template #trailing>
        <div class="flex gap-2">
          <NuxtLink
            to="/workouts/new?sport=run"
            class="px-3.5 py-2 rounded-full text-[12px] font-mono uppercase tracking-mono border border-line hover:border-ink transition"
          >
            + Run
          </NuxtLink>
          <NuxtLink
            to="/workouts/new?sport=bike"
            class="px-3.5 py-2 rounded-full text-[12px] font-mono uppercase tracking-mono bg-ink text-bg hover:opacity-90 transition"
          >
            + Ride
          </NuxtLink>
        </div>
      </template>
    </UiSectionHeader>
    <p class="text-[13px] text-mute mb-5 max-w-[640px] leading-relaxed">
      Write workouts in intervals.icu's syntax, check them against intervals.icu itself, put them in your plan and push
      them to your watch.
    </p>

    <div class="flex gap-1.5 mb-4" role="tablist" aria-label="Filter by sport">
      <button
        v-for="f in (['all', 'run', 'bike'] as const)"
        :key="f"
        type="button"
        role="tab"
        :aria-selected="filter === f"
        class="px-3 py-1 rounded-full text-[11px] font-mono uppercase tracking-mono border transition"
        :class="filter === f ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink'"
        @click="filter = f"
      >
        {{ f === 'all' ? 'All' : f === 'run' ? 'Run' : 'Ride' }}
      </button>
    </div>

    <div v-if="loading && !data" class="grid grid-cols-1 md:grid-cols-2 gap-3" role="status" aria-label="Loading workouts">
      <UiSkeleton v-for="i in 4" :key="i" class="h-[120px]" />
    </div>
    <p v-else-if="error" class="text-[12.5px] text-danger py-6">Couldn't load your workouts.</p>
    <UiCard v-else-if="!items.length" class="text-center py-10">
      <p class="text-[14px] font-semibold mb-1">{{ filter === 'all' ? 'No saved workouts yet' : 'None for this sport' }}</p>
      <p class="text-[12.5px] text-mute mb-4">
        Start one from scratch, or open a session in your plan and choose “Edit workout”.
      </p>
      <NuxtLink to="/workouts/new?sport=run" class="text-[12px] font-mono uppercase tracking-mono text-accent hover:underline">
        Write a workout →
      </NuxtLink>
    </UiCard>

    <div v-else class="grid grid-cols-1 md:grid-cols-2 gap-3">
      <UiCard v-for="w in items" :key="w.id" tight padding="p-4" class="group">
        <div class="flex items-start justify-between gap-3 mb-3">
          <NuxtLink :to="`/workouts/${w.id}`" class="min-w-0 flex-1">
            <div class="flex items-center gap-2 mb-0.5">
              <span class="text-[11px] font-mono uppercase tracking-mono font-semibold" :style="{ color: sportColor(w.sport) }">
                {{ w.sport === 'bike' ? 'Ride' : 'Run' }}
              </span>
              <span class="text-[11px] font-mono text-mute-2">
                {{ w.resolved.totals.estimated ? '≈' : '' }}{{ fmtDuration(w.resolved.totals.duration) }}
                <template v-if="w.resolved.totals.distance"> · {{ fmtDistance(w.resolved.totals.distance) }}</template>
                <template v-if="w.resolved.totals.load != null"> · load {{ w.resolved.totals.load }}</template>
              </span>
            </div>
            <h3 class="font-display font-bold text-[16px] leading-tight truncate group-hover:underline">{{ w.name }}</h3>
          </NuxtLink>
          <button
            type="button"
            class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-danger transition shrink-0"
            :aria-label="`Delete ${w.name}`"
            @click="remove(w)"
          >
            Delete
          </button>
        </div>
        <NuxtLink :to="`/workouts/${w.id}`" :aria-label="`Open ${w.name}`" class="block">
          <WorkoutChart :timeline="w.resolved.timeline" compact />
        </NuxtLink>
      </UiCard>
    </div>
  </div>
</template>
