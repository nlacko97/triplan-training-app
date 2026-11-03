<script setup lang="ts">
import type { AthleteProfileInput } from '~~/shared/schemas/profile'
import { refreshOnboardingState, useOnboardingState } from '~/composables/useOnboarding'

definePageMeta({ middleware: 'auth', layout: 'onboarding' })

const state = useOnboardingState()
if (!state.value) await refreshOnboardingState()

const saving = ref(false)
const error = ref<string | null>(null)
const api = useApi()

async function save(data: AthleteProfileInput) {
  error.value = null
  saving.value = true
  try {
    await api('/api/profile', { method: 'PUT', body: data })
    await refreshOnboardingState()
    await navigateTo('/onboarding/metrics')
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Save failed.'
  } finally {
    saving.value = false
  }
}

function skip() {
  return navigateTo('/onboarding/metrics')
}
</script>

<template>
  <div class="pt-6">
    <UiMonoLabel class="mb-2">Step 02 · Profile</UiMonoLabel>
    <h1 class="font-display font-extrabold text-[32px] md:text-4xl leading-[0.95] tracking-tight mb-3">
      Tell us about you.
    </h1>
    <p class="text-[13.5px] text-mute leading-relaxed mb-6">
      Background and constraints help the coach personalise advice later. Skip
      anything that doesn't apply.
    </p>

    <FormsProfileForm
      :initial="state?.profile.data ?? {}"
      submit-label="Save & continue"
      skippable
      :saving="saving"
      @submit="save"
      @skip="skip"
    />

    <p v-if="error" class="text-[12.5px] text-warn font-mono mt-3">{{ error }}</p>
  </div>
</template>
