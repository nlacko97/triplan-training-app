<script setup lang="ts">
import { raceDistanceLabel, type RaceInput } from '~~/shared/schemas/race'
import { completeOnboarding, refreshOnboardingState, useOnboardingState } from '~/composables/useOnboarding'

definePageMeta({ middleware: 'auth', layout: 'onboarding' })

const state = useOnboardingState()
if (!state.value) await refreshOnboardingState()

const api = useApi()
const races = ref<{ id: number; name: string; distance: string; customDistances: { swimKm?: number; bikeKm?: number; runKm?: number } | null; raceDate: string; location: string | null }[]>([])
const showForm = ref(false)
const loaded = ref(false)
const saving = ref(false)
const error = ref<string | null>(null)

async function loadRaces() {
  const data = await api<{ races: typeof races.value }>('/api/races')
  races.value = data.races
}
// Not awaited: the step shows at once. Auto-open the form when there are no races yet (wizard ergonomics).
loadRaces()
  .then(() => {
    if (races.value.length === 0) showForm.value = true
  })
  .catch(() => (showForm.value = true))
  .finally(() => (loaded.value = true))

async function add(data: RaceInput) {
  error.value = null
  saving.value = true
  try {
    await api('/api/races', { method: 'POST', body: data })
    await loadRaces()
    await refreshOnboardingState()
    showForm.value = false
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Save failed.'
  } finally {
    saving.value = false
  }
}

async function remove(id: number) {
  await api(`/api/races/${id}`, { method: 'DELETE' })
  await loadRaces()
  await refreshOnboardingState()
}

const finishing = ref(false)
async function finish() {
  if (finishing.value) return
  finishing.value = true
  try {
    await completeOnboarding()
    await navigateTo('/onboarding/done')
  } finally {
    finishing.value = false
  }
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' })
}
</script>

<template>
  <div class="pt-6">
    <UiMonoLabel class="mb-2">Step 04 · Races</UiMonoLabel>
    <h1 class="font-display font-extrabold text-[32px] md:text-4xl leading-[0.95] tracking-tight mb-3">
      Got a race coming up?
    </h1>
    <p class="text-[13.5px] text-mute leading-relaxed mb-6">
      Add the events you're aiming for — A race first, then B and C. You can
      always edit this from <code class="text-[12px] font-mono">/races</code> later.
    </p>

    <!-- Existing races -->
    <UiSkeleton v-if="!loaded" class="h-[240px] mb-3" />
    <ul v-else-if="races.length > 0" class="space-y-2 mb-4">
      <li v-for="r in races" :key="r.id">
        <UiCard tight padding="p-4">
          <div class="flex items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="font-medium text-[14px] truncate">{{ r.name }}</div>
              <div class="text-[11.5px] font-mono uppercase tracking-mono text-mute mt-0.5">
                {{ raceDistanceLabel(r.distance, r.customDistances) }} · {{ formatDate(r.raceDate) }}
                <span v-if="r.location"> · {{ r.location }}</span>
              </div>
            </div>
            <button
              type="button"
              class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-warn transition"
              @click="remove(r.id)"
            >
              Remove
            </button>
          </div>
        </UiCard>
      </li>
    </ul>

    <UiCard v-if="loaded && showForm" tight class="mb-3">
      <FormsRaceForm
        submit-label="Add race"
        :saving="saving"
        @submit="add"
        @cancel="showForm = false"
      />
    </UiCard>

    <button
      v-else-if="loaded"
      type="button"
      class="w-full py-3 rounded-card-tight border border-dashed border-line text-[13px] text-mute hover:text-ink hover:border-ink transition mb-4"
      @click="showForm = true"
    >
      + Add a race
    </button>

    <p v-if="error" class="text-[12.5px] text-warn font-mono mt-3">{{ error }}</p>

    <div class="flex items-center justify-between gap-3 pt-2">
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
        {{ races.length }} race{{ races.length === 1 ? '' : 's' }}
      </span>
      <button
        type="button"
        :disabled="finishing"
        class="px-6 py-3 rounded-card-tight font-medium text-sm bg-ink text-bg disabled:opacity-50"
        @click="finish"
      >
        {{ races.length === 0 ? 'Skip & finish setup' : 'Finish setup' }}
      </button>
    </div>
  </div>
</template>
