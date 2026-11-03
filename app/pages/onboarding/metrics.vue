<script setup lang="ts">
import type { AthleteMetricsInput } from '~~/shared/schemas/metrics'
import { refreshOnboardingState, useOnboardingState } from '~/composables/useOnboarding'

definePageMeta({ middleware: 'auth', layout: 'onboarding' })

const state = useOnboardingState()
if (!state.value) await refreshOnboardingState()

const saving = ref(false)
const error = ref<string | null>(null)
const api = useApi()

async function save(data: AthleteMetricsInput) {
  error.value = null
  saving.value = true
  try {
    await api('/api/metrics', { method: 'PUT', body: data })
    await refreshOnboardingState()
    await navigateTo('/onboarding/races')
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Save failed.'
  } finally {
    saving.value = false
  }
}

function skip() {
  return navigateTo('/onboarding/races')
}
</script>

<template>
  <div class="pt-6">
    <UiMonoLabel class="mb-2">Step 03 · Metrics</UiMonoLabel>
    <h1 class="font-display font-extrabold text-[32px] md:text-4xl leading-[0.95] tracking-tight mb-3">
      Your numbers.
    </h1>
    <p class="text-[13.5px] text-mute leading-relaxed mb-6">
      FTP, threshold pace, and max HR drive every workout target. Don't sweat
      the ones you don't know — you can come back to this any time.
    </p>

    <FormsMetricsForm
      :initial="state?.metrics.data ?? {}"
      submit-label="Save & continue"
      skippable
      :saving="saving"
      @submit="save"
      @skip="skip"
    />

    <p v-if="error" class="text-[12.5px] text-warn font-mono mt-3">{{ error }}</p>
  </div>
</template>
