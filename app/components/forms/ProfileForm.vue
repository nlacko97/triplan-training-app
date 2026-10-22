<script setup lang="ts">
import type { AthleteProfileInput } from '~~/shared/schemas/profile'

/**
 * Profile form shared by /onboarding/profile and /settings/profile. The parent
 * controls submission so the wizard can navigate forward while settings stays
 * on the same page.
 */
const props = defineProps<{
  initial: AthleteProfileInput
  submitLabel: string
  /** Show the "Skip for now" link (wizard only). */
  skippable?: boolean
  saving?: boolean
}>()
const emit = defineEmits<{
  submit: [data: AthleteProfileInput]
  skip: []
}>()

const form = reactive<AthleteProfileInput>({
  gender: props.initial.gender ?? 'unspecified',
  dateOfBirth: props.initial.dateOfBirth ?? null,
  heightCm: props.initial.heightCm ?? null,
  weightKg: props.initial.weightKg ?? null,
  maxHr: props.initial.maxHr ?? null,
  sportsBackground: props.initial.sportsBackground ?? null,
  identityText: props.initial.identityText ?? null,
  contextText: props.initial.contextText ?? null,
})

function onSubmit() {
  const payload: AthleteProfileInput = {
    gender: form.gender ?? null,
    dateOfBirth: form.dateOfBirth || null,
    heightCm: nullable(form.heightCm),
    weightKg: nullable(form.weightKg),
    maxHr: nullable(form.maxHr),
    sportsBackground: form.sportsBackground?.trim() || null,
    identityText: form.identityText?.trim() || null,
    contextText: form.contextText?.trim() || null,
  }
  emit('submit', payload)
}

function nullable(v: number | null | undefined): number | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'string') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return Number.isFinite(v) ? v : null
}
</script>

<template>
  <form class="space-y-4" @submit.prevent="onSubmit">
    <label class="block">
      <UiMonoLabel class="mb-1.5">Gender</UiMonoLabel>
      <select
        v-model="form.gender"
        class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
      >
        <option value="unspecified">Prefer not to say</option>
        <option value="male">Male</option>
        <option value="female">Female</option>
      </select>
    </label>

    <div class="grid grid-cols-2 gap-3">
      <label class="block">
        <UiMonoLabel class="mb-1.5">Date of birth</UiMonoLabel>
        <input
          v-model="form.dateOfBirth"
          type="date"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
        />
      </label>
      <label class="block">
        <UiMonoLabel class="mb-1.5">Max HR · bpm</UiMonoLabel>
        <input
          v-model.number="form.maxHr"
          type="number"
          min="100"
          max="230"
          placeholder="—"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
        />
      </label>
    </div>

    <div class="grid grid-cols-2 gap-3">
      <label class="block">
        <UiMonoLabel class="mb-1.5">Height · cm</UiMonoLabel>
        <input
          v-model.number="form.heightCm"
          type="number"
          min="80"
          max="260"
          placeholder="—"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
        />
      </label>
      <label class="block">
        <UiMonoLabel class="mb-1.5">Weight · kg</UiMonoLabel>
        <input
          v-model.number="form.weightKg"
          type="number"
          min="25"
          max="250"
          step="0.1"
          placeholder="—"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
        />
      </label>
    </div>

    <label class="block">
      <UiMonoLabel class="mb-1.5">Sports background</UiMonoLabel>
      <textarea
        v-model="form.sportsBackground"
        rows="3"
        placeholder="e.g. road cyclist for 6 years, ran 2 marathons, new to swimming…"
        class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink resize-y"
      />
    </label>

    <label class="block">
      <UiMonoLabel class="mb-1.5">What kind of athlete are you?</UiMonoLabel>
      <textarea
        v-model="form.identityText"
        rows="2"
        placeholder="e.g. age-group triathlete chasing a sub-12 70.3"
        class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink resize-y"
      />
    </label>

    <label class="block">
      <UiMonoLabel class="mb-1.5">Anything we should know?</UiMonoLabel>
      <textarea
        v-model="form.contextText"
        rows="3"
        placeholder="injuries, schedule constraints, family obligations, etc."
        class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink resize-y"
      />
    </label>

    <div class="flex items-center justify-between gap-3 pt-2">
      <button
        v-if="skippable"
        type="button"
        class="text-[12px] font-mono uppercase tracking-mono text-mute hover:text-ink transition"
        @click="emit('skip')"
      >
        Skip for now
      </button>
      <span v-else />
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
