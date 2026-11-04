<script setup lang="ts">
import { BIKE_PRESETS, RUN_PRESETS, raceKind, type RaceDistance, type RaceInput, type RaceKind } from '~~/shared/schemas/race'

const props = defineProps<{
  initial?: Partial<RaceInput>
  submitLabel: string
  saving?: boolean
}>()
const emit = defineEmits<{
  submit: [data: RaceInput]
  cancel: []
}>()

const form = reactive<RaceInput>({
  name: props.initial?.name ?? '',
  distance: (props.initial?.distance ?? 'olympic') as RaceDistance,
  customDistances: props.initial?.customDistances ?? null,
  raceDate: props.initial?.raceDate ?? '',
  location: props.initial?.location ?? '',
  notes: props.initial?.notes ?? '',
})

const kinds: Array<{ value: RaceKind; label: string }> = [
  { value: 'triathlon', label: 'Triathlon' },
  { value: 'run', label: 'Run' },
  { value: 'bike', label: 'Cycling' },
]
const kind = ref<RaceKind>(raceKind(form.distance, form.customDistances))

// Run and ride races are stored as a custom race with one leg.
const presets = computed(() => (kind.value === 'run' ? RUN_PRESETS : BIKE_PRESETS))
const legKey = computed(() => (kind.value === 'run' ? 'runKm' : 'bikeKm') as 'runKm' | 'bikeKm')
const legKm = ref<number | null>(
  kind.value === 'triathlon' ? null : (form.customDistances?.[kind.value === 'run' ? 'runKm' : 'bikeKm'] ?? null),
)
const activePreset = computed(() => presets.value.find((p) => legKm.value != null && Math.abs(p.km - legKm.value) < 0.01)?.key ?? 'custom')

function setKind(k: RaceKind) {
  if (k === kind.value) return
  kind.value = k
  if (k === 'triathlon') {
    form.distance = 'olympic'
    form.customDistances = null
    legKm.value = null
  } else {
    form.distance = 'custom'
    legKm.value = k === 'run' ? 21.0975 : 100
  }
}

const isCustomTri = computed(() => kind.value === 'triathlon' && form.distance === 'custom')

watch(isCustomTri, (v) => {
  if (v && !form.customDistances) form.customDistances = { swimKm: 0, bikeKm: 0, runKm: 0 }
  if (!v && kind.value === 'triathlon') form.customDistances = null
})

const error = ref<string | null>(null)

function onSubmit() {
  error.value = null
  if (!form.name.trim()) {
    error.value = 'Race name is required.'
    return
  }
  if (!form.raceDate) {
    error.value = 'Race date is required.'
    return
  }
  let distance: RaceDistance = form.distance
  let customDistances = form.distance === 'custom' ? form.customDistances ?? null : null
  if (kind.value !== 'triathlon') {
    if (!legKm.value || legKm.value <= 0) {
      error.value = 'Enter the race distance in km.'
      return
    }
    distance = 'custom'
    customDistances = { [legKey.value]: legKm.value }
  }
  const payload: RaceInput = {
    name: form.name.trim(),
    distance,
    customDistances,
    raceDate: form.raceDate,
    location: form.location?.trim() || null,
    notes: form.notes?.trim() || null,
  }
  emit('submit', payload)
}
</script>

<template>
  <form class="space-y-4" @submit.prevent="onSubmit">
    <label class="block">
      <UiMonoLabel class="mb-1.5">Race name</UiMonoLabel>
      <input
        v-model="form.name"
        type="text"
        required
        placeholder="e.g. IM 70.3 Lisbon, Cluj Half Marathon"
        class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
      />
    </label>

    <div>
      <UiMonoLabel class="mb-1.5">Race type</UiMonoLabel>
      <div class="inline-flex rounded-full border border-line bg-bg p-0.5" role="radiogroup" aria-label="Race type">
        <button
          v-for="k in kinds"
          :key="k.value"
          type="button"
          role="radio"
          :aria-checked="kind === k.value"
          class="px-3.5 py-1.5 rounded-full text-[12px] font-mono uppercase tracking-mono transition"
          :class="kind === k.value ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          @click="setKind(k.value)"
        >
          {{ k.label }}
        </button>
      </div>
    </div>

    <div class="grid grid-cols-2 gap-3">
      <label v-if="kind === 'triathlon'" class="block">
        <UiMonoLabel class="mb-1.5">Distance</UiMonoLabel>
        <select
          v-model="form.distance"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
        >
          <option value="sprint">Sprint</option>
          <option value="olympic">Olympic</option>
          <option value="70.3">70.3 / Half</option>
          <option value="ironman">Ironman</option>
          <option value="custom">Custom</option>
        </select>
      </label>
      <label v-else class="block">
        <UiMonoLabel class="mb-1.5">Distance</UiMonoLabel>
        <select
          :value="activePreset"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
          @change="(e) => { const v = (e.target as HTMLSelectElement).value; const p = presets.find((x) => x.key === v); legKm = p ? p.km : (legKm ?? 10) }"
        >
          <option v-for="p in presets" :key="p.key" :value="p.key">{{ p.label }}</option>
          <option value="custom">Other distance</option>
        </select>
      </label>
      <label class="block">
        <UiMonoLabel class="mb-1.5">Date</UiMonoLabel>
        <input
          v-model="form.raceDate"
          type="date"
          required
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
        />
      </label>
    </div>

    <label v-if="kind !== 'triathlon' && activePreset === 'custom'" class="block max-w-[200px]">
      <div class="text-[11px] text-mute mb-1">{{ kind === 'run' ? 'Run' : 'Ride' }} · km</div>
      <input
        v-model.number="legKm"
        type="number"
        min="0.1"
        step="0.1"
        class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
      />
    </label>

    <div v-if="isCustomTri && form.customDistances" class="grid grid-cols-3 gap-3">
      <label class="block">
        <div class="text-[11px] text-mute mb-1">Swim · km</div>
        <input
          v-model.number="form.customDistances.swimKm"
          type="number"
          min="0"
          step="0.1"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
        />
      </label>
      <label class="block">
        <div class="text-[11px] text-mute mb-1">Bike · km</div>
        <input
          v-model.number="form.customDistances.bikeKm"
          type="number"
          min="0"
          step="0.1"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
        />
      </label>
      <label class="block">
        <div class="text-[11px] text-mute mb-1">Run · km</div>
        <input
          v-model.number="form.customDistances.runKm"
          type="number"
          min="0"
          step="0.1"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
        />
      </label>
    </div>

    <label class="block">
      <UiMonoLabel class="mb-1.5">Location</UiMonoLabel>
      <input
        v-model="form.location"
        type="text"
        placeholder="City, country"
        class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
      />
    </label>

    <label class="block">
      <UiMonoLabel class="mb-1.5">Notes</UiMonoLabel>
      <textarea
        v-model="form.notes"
        rows="2"
        placeholder="Course profile, weather concerns, etc."
        class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink resize-y"
      />
    </label>

    <p v-if="error" class="text-[12.5px] text-warn font-mono">{{ error }}</p>

    <div class="flex items-center justify-end gap-3 pt-1">
      <button
        type="button"
        class="text-[12px] font-mono uppercase tracking-mono text-mute hover:text-ink transition"
        @click="emit('cancel')"
      >
        Cancel
      </button>
      <button
        type="submit"
        :disabled="saving"
        class="px-6 py-3 rounded-card-tight font-medium text-sm bg-ink text-bg disabled:opacity-50"
      >
        {{ saving ? 'Saving…' : submitLabel }}
      </button>
    </div>
  </form>
</template>
