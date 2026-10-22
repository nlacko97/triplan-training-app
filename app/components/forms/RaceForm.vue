<script setup lang="ts">
import type { RaceInput, RaceDistance } from '~~/shared/schemas/race'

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

const isCustom = computed(() => form.distance === 'custom')

watch(isCustom, (v) => {
  if (v && !form.customDistances) form.customDistances = { swimKm: 0, bikeKm: 0, runKm: 0 }
  if (!v) form.customDistances = null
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
  const payload: RaceInput = {
    name: form.name.trim(),
    distance: form.distance,
    customDistances: form.distance === 'custom' ? form.customDistances ?? null : null,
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
        placeholder="e.g. IM 70.3 Lisbon"
        class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
      />
    </label>

    <div class="grid grid-cols-2 gap-3">
      <label class="block">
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

    <div v-if="isCustom && form.customDistances" class="grid grid-cols-3 gap-3">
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
