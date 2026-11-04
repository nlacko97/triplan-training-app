<script setup lang="ts">
/**
 * Plan generation wizard form. Renders inside the empty state on /plan when
 * the user has no active plan. All fields validate client-side; the same
 * payload is re-validated server-side by planGenerationInputSchema.
 */
import {
  PERIODIZATION_LABELS,
  type PlanGenerationInput,
  type PeriodizationModel,
  type RacePriority,
  type DayName,
  DAY_NAMES,
} from '~~/shared/schemas/plan'
import { raceDistanceLabel } from '~~/shared/schemas/race'

type RaceRow = {
  id: number
  name: string
  distance: string
  customDistances?: { swimKm?: number; bikeKm?: number; runKm?: number } | null
  raceDate: string
  location: string | null
}

const props = defineProps<{
  races: RaceRow[]
  generating: boolean
  error: string | null
}>()
const emit = defineEmits<{
  submit: [data: PlanGenerationInput]
}>()

type Selected = { raceId: number; priority: RacePriority | null }

// Defaults: next Monday for the start date, priorities seeded by race order.
function nextMondayIso(): string {
  // Local calendar — "next Monday" is relative to the athlete's day, not UTC.
  const today = new Date()
  const day = today.getDay() // 0=Sun..6=Sat
  const offset = day === 1 ? 7 : ((8 - day) % 7) || 7
  return localIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset))
}

const sortedRaces = computed(() =>
  [...props.races].sort((a, b) => a.raceDate.localeCompare(b.raceDate)),
)

const startDate = ref(nextMondayIso())
const weeklyHoursTarget = ref(8)
const periodization = ref<PeriodizationModel>('three_build_one_deload')
const focusPrompt = ref('')
const preferredLongRideDay = ref<DayName>('saturday')
const preferredLongRunDay = ref<DayName>('sunday')
const preferredRestDay = ref<DayName>('monday')

const trainingDays = reactive<Record<DayName, boolean>>({
  monday: false,
  tuesday: true,
  wednesday: true,
  thursday: true,
  friday: true,
  saturday: true,
  sunday: true,
})

const selected = ref<Selected[]>([])

// Seed initial selection — first three races, A/B/C in date order.
watchEffect(() => {
  if (selected.value.length === 0 && sortedRaces.value.length) {
    const priorities: RacePriority[] = ['A', 'B', 'C']
    selected.value = sortedRaces.value.slice(0, 3).map((r, i) => ({
      raceId: r.id,
      priority: priorities[i] ?? 'C',
    }))
  }
})

function togglePriority(raceId: number, priority: RacePriority) {
  const existing = selected.value.find((s) => s.raceId === raceId)
  if (existing && existing.priority === priority) {
    // Toggling the same chip removes the race from the plan.
    selected.value = selected.value.filter((s) => s.raceId !== raceId)
    return
  }
  // If another race already holds 'A', demote it to B before assigning A here.
  if (priority === 'A') {
    selected.value = selected.value.map((s) =>
      s.priority === 'A' ? { ...s, priority: 'B' as RacePriority } : s,
    )
  }
  if (existing) {
    existing.priority = priority
  } else {
    if (selected.value.length >= 3) {
      validationError.value = 'A plan can target up to 3 races.'
      return
    }
    selected.value.push({ raceId, priority })
  }
  validationError.value = null
}

const validationError = ref<string | null>(null)

const availableDays = computed(() =>
  DAY_NAMES.filter((d) => trainingDays[d]),
)

function dayLabel(d: DayName) {
  return d.charAt(0).toUpperCase() + d.slice(1, 3)
}

function onSubmit() {
  validationError.value = null
  const raceEntries = selected.value
    .filter((s) => s.priority !== null)
    .map((s) => ({ raceId: s.raceId, priority: s.priority! }))

  if (raceEntries.length === 0) {
    validationError.value = 'Pick at least one race.'
    return
  }
  if (raceEntries.filter((r) => r.priority === 'A').length !== 1) {
    validationError.value = 'Exactly one race must be priority A.'
    return
  }
  if (availableDays.value.length < 3) {
    validationError.value = 'Pick at least 3 training days.'
    return
  }
  if (!availableDays.value.includes(preferredLongRideDay.value)) {
    validationError.value = 'Long ride day must be one of your training days.'
    return
  }
  if (!availableDays.value.includes(preferredLongRunDay.value)) {
    validationError.value = 'Long run day must be one of your training days.'
    return
  }
  if (availableDays.value.includes(preferredRestDay.value)) {
    validationError.value = 'Rest day must not be one of your training days.'
    return
  }

  emit('submit', {
    startDate: startDate.value,
    races: raceEntries,
    weeklyHoursTarget: weeklyHoursTarget.value,
    availableDays: availableDays.value,
    preferredLongRideDay: preferredLongRideDay.value,
    preferredLongRunDay: preferredLongRunDay.value,
    preferredRestDay: preferredRestDay.value,
    periodization: periodization.value,
    focusPrompt: focusPrompt.value.trim() || null,
  })
}
</script>

<template>
  <form class="space-y-6" @submit.prevent="onSubmit">
    <!-- Races -->
    <section>
      <UiMonoLabel class="mb-2">Goal races · pick up to 3</UiMonoLabel>
      <div v-if="sortedRaces.length === 0" class="text-[13px] text-mute py-4">
        Add at least one race in
        <NuxtLink to="/races" class="underline text-ink">/races</NuxtLink>
        before generating a plan.
      </div>
      <ul v-else class="space-y-2">
        <li
          v-for="race in sortedRaces"
          :key="race.id"
          class="flex items-center justify-between gap-3 bg-bg border border-line rounded-card-tight px-3.5 py-3"
        >
          <div class="min-w-0">
            <div class="text-[14px] font-medium truncate">{{ race.name }}</div>
            <div class="text-[11px] font-mono uppercase tracking-mono text-mute">
              {{ raceDistanceLabel(race.distance, race.customDistances) }} · {{ race.raceDate }}
            </div>
          </div>
          <div class="flex gap-1.5 shrink-0">
            <button
              v-for="p in (['A', 'B', 'C'] as RacePriority[])"
              :key="p"
              type="button"
              class="w-9 h-9 rounded-full text-[12px] font-mono font-bold transition border"
              :class="
                selected.find((s) => s.raceId === race.id && s.priority === p)
                  ? 'bg-ink text-bg border-ink'
                  : 'bg-card text-mute border-line hover:border-ink hover:text-ink'
              "
              @click="togglePriority(race.id, p)"
            >
              {{ p }}
            </button>
          </div>
        </li>
      </ul>
    </section>

    <!-- Start date + hours -->
    <section class="grid grid-cols-2 gap-3">
      <label class="block">
        <UiMonoLabel class="mb-1.5">Plan start</UiMonoLabel>
        <input
          v-model="startDate"
          type="date"
          required
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
        />
      </label>
      <label class="block">
        <UiMonoLabel class="mb-1.5">Weekly hours · target</UiMonoLabel>
        <input
          v-model.number="weeklyHoursTarget"
          type="number"
          min="2"
          max="30"
          step="0.5"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
        />
      </label>
    </section>

    <!-- Periodization -->
    <label class="block">
      <UiMonoLabel class="mb-1.5">Periodization model</UiMonoLabel>
      <select
        v-model="periodization"
        class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
      >
        <option v-for="(label, key) in PERIODIZATION_LABELS" :key="key" :value="key">
          {{ label }}
        </option>
      </select>
    </label>

    <!-- Training days -->
    <section>
      <UiMonoLabel class="mb-2">Training days · tap to toggle</UiMonoLabel>
      <div class="grid grid-cols-7 gap-1.5">
        <button
          v-for="d in DAY_NAMES"
          :key="d"
          type="button"
          class="py-3 rounded-card-tight text-[11px] font-mono uppercase tracking-mono border transition"
          :class="
            trainingDays[d]
              ? 'bg-ink text-bg border-ink'
              : 'bg-card text-mute-2 border-line hover:border-ink'
          "
          @click="trainingDays[d] = !trainingDays[d]"
        >
          {{ dayLabel(d) }}
        </button>
      </div>
    </section>

    <!-- Day preferences -->
    <section class="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <label class="block">
        <UiMonoLabel class="mb-1.5">Long ride</UiMonoLabel>
        <select
          v-model="preferredLongRideDay"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
        >
          <option v-for="d in DAY_NAMES" :key="d" :value="d">{{ d }}</option>
        </select>
      </label>
      <label class="block">
        <UiMonoLabel class="mb-1.5">Long run</UiMonoLabel>
        <select
          v-model="preferredLongRunDay"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
        >
          <option v-for="d in DAY_NAMES" :key="d" :value="d">{{ d }}</option>
        </select>
      </label>
      <label class="block">
        <UiMonoLabel class="mb-1.5">Rest day</UiMonoLabel>
        <select
          v-model="preferredRestDay"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
        >
          <option v-for="d in DAY_NAMES" :key="d" :value="d">{{ d }}</option>
        </select>
      </label>
    </section>

    <!-- Free-text prompt -->
    <label class="block">
      <UiMonoLabel class="mb-1.5">Focus / constraints · optional</UiMonoLabel>
      <textarea
        v-model="focusPrompt"
        rows="3"
        placeholder="e.g. coming off knee tendonitis — keep run volume conservative for first 4 weeks; hate the trainer so move bike intervals outdoors when possible."
        class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink resize-y"
      />
    </label>

    <p v-if="validationError || error" class="text-[12.5px] text-warn font-mono">
      {{ validationError || error }}
    </p>

    <div class="flex items-center justify-end gap-3 pt-1">
      <button
        type="submit"
        :disabled="generating || sortedRaces.length === 0"
        class="px-6 py-3 rounded-card-tight font-medium text-sm bg-ink text-bg disabled:opacity-50 inline-flex items-center gap-2"
      >
        <span
          v-if="generating"
          class="w-3 h-3 rounded-full border-2 border-bg border-t-transparent animate-spin"
        />
        {{ generating ? 'Generating plan…' : 'Generate plan' }}
      </button>
    </div>
  </form>
</template>
