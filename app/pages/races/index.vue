<script setup lang="ts">
import { raceDistanceLabel, type RaceInput } from '~~/shared/schemas/race'

definePageMeta({ middleware: 'auth' })

type RaceRow = {
  id: number
  name: string
  distance: 'sprint' | 'olympic' | '70.3' | 'ironman' | 'custom'
  customDistances: { swimKm?: number; bikeKm?: number; runKm?: number } | null
  raceDate: string
  location: string | null
  notes: string | null
}

const api = useApi()
const { confirm } = useConfirm()
// Cached across navigation: coming back shows the list at once while it refreshes.
const races = usePageCache<RaceRow[]>('races:list', () => [])
const loaded = usePageCache('races:loaded', () => false)
const editingId = ref<number | null>(null)
const route = useRoute()
const adding = ref(route.query.new === '1')
const saving = ref(false)
const error = ref<string | null>(null)

async function load() {
  const data = await api<{ races: RaceRow[] }>('/api/races')
  races.value = data.races
  loaded.value = true
}
// Never awaited: the page shows at once and fills in.
load().catch((e) => (error.value = e instanceof Error ? e.message : 'Failed to load races.'))

function startAdd() {
  editingId.value = null
  adding.value = true
}
function startEdit(id: number) {
  adding.value = false
  editingId.value = id
}
function cancel() {
  adding.value = false
  editingId.value = null
  error.value = null
}

async function add(data: RaceInput) {
  error.value = null
  saving.value = true
  try {
    await api('/api/races', { method: 'POST', body: data })
    adding.value = false
    await load()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Save failed.'
  } finally {
    saving.value = false
  }
}

async function update(id: number, data: RaceInput) {
  error.value = null
  saving.value = true
  try {
    await api(`/api/races/${id}`, { method: 'PATCH', body: data })
    editingId.value = null
    await load()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Save failed.'
  } finally {
    saving.value = false
  }
}

async function remove(id: number) {
  const ok = await confirm({ title: 'Delete this race?', confirmLabel: 'Delete', tone: 'danger' })
  if (!ok) return
  try {
    await api(`/api/races/${id}`, { method: 'DELETE' })
    await load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Delete failed.'
  }
}

function editingRace(id: number) {
  const r = races.value.find((x) => x.id === id)
  if (!r) return undefined
  return {
    name: r.name,
    distance: r.distance,
    customDistances: r.customDistances,
    raceDate: r.raceDate,
    location: r.location,
    notes: r.notes,
  }
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' })
}
</script>

<template>
  <header class="pt-5 pb-5 flex items-end justify-between gap-3">
    <div>
      <UiMonoLabel class="mb-2">Calendar</UiMonoLabel>
      <h1 class="font-display font-extrabold text-[28px] md:text-[34px] leading-[1] tracking-tight">
        Races
      </h1>
    </div>
    <button
      v-if="!adding"
      type="button"
      class="px-4 py-2.5 rounded-card-tight font-medium text-sm bg-ink text-bg"
      @click="startAdd"
    >
      + Add race
    </button>
  </header>

  <UiCard v-if="adding" tight class="mb-4">
    <UiMonoLabel class="mb-3">New race</UiMonoLabel>
    <FormsRaceForm
      submit-label="Add race"
      :saving="saving"
      @submit="add"
      @cancel="cancel"
    />
  </UiCard>

  <p v-if="error" class="text-[12.5px] text-warn font-mono mb-3">{{ error }}</p>

  <div v-if="!loaded && races.length === 0" class="space-y-3" role="status" aria-label="Loading races">
    <UiSkeleton v-for="i in 2" :key="i" class="h-[92px]" />
  </div>
  <p v-else-if="races.length === 0 && !adding" class="text-[13px] text-mute py-8 text-center">
    No races yet. Add your A race when you have one — periodization works from there.
  </p>

  <ul v-else class="space-y-3">
    <li v-for="r in races" :key="r.id">
      <UiCard v-if="editingId !== r.id" tight padding="p-4">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0 flex-1">
            <NuxtLink :to="`/races/${r.id}`" class="font-display font-bold text-[17px] leading-tight hover:text-accent transition">
              {{ r.name }}
            </NuxtLink>
            <div class="text-[11.5px] font-mono uppercase tracking-mono text-mute mt-1">
              {{ raceDistanceLabel(r.distance, r.customDistances) }} · {{ formatDate(r.raceDate) }}
              <span v-if="r.location"> · {{ r.location }}</span>
            </div>
            <p v-if="r.notes" class="text-[12.5px] text-mute mt-2 leading-relaxed">{{ r.notes }}</p>
          </div>
          <div class="flex flex-col gap-1.5 items-end shrink-0">
            <NuxtLink
              :to="`/races/${r.id}`"
              class="text-[11px] font-mono uppercase tracking-mono text-accent hover:text-ink transition"
            >
              Predict
            </NuxtLink>
            <button
              type="button"
              class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition"
              @click="startEdit(r.id)"
            >
              Edit
            </button>
            <button
              type="button"
              class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-warn transition"
              @click="remove(r.id)"
            >
              Delete
            </button>
          </div>
        </div>
      </UiCard>

      <UiCard v-else tight>
        <UiMonoLabel class="mb-3">Edit race</UiMonoLabel>
        <FormsRaceForm
          :initial="editingRace(r.id)"
          submit-label="Save"
          :saving="saving"
          @submit="(d) => update(r.id, d)"
          @cancel="cancel"
        />
      </UiCard>
    </li>
  </ul>
</template>
