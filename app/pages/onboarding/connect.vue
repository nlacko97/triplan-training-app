<script setup lang="ts">
/**
 * Onboarding step 1: connect a data source. Garmin direct is the default;
 * intervals.icu is the alternative for athletes who already use it. Optional:
 * the athlete can skip and connect later in Settings → Data sources.
 */
import { refreshOnboardingState, useOnboardingState } from '~/composables/useOnboarding'

definePageMeta({ middleware: 'auth', layout: 'onboarding' })

const state = useOnboardingState()
if (!state.value) await refreshOnboardingState()

const api = useApi()
const showIntervals = ref(false)
const form = reactive({ athleteId: '', apiKey: '' })
const busy = ref(false)
const error = ref<string | null>(null)
const connected = computed(() => !!state.value && (state.value.sources.garmin || state.value.sources.intervals))

async function connectIntervals() {
  error.value = null
  busy.value = true
  try {
    await api('/api/sync/intervals-icu/connect', {
      method: 'POST',
      body: { athleteId: form.athleteId.trim(), apiKey: form.apiKey.trim() },
    })
    form.apiKey = ''
    await refreshOnboardingState()
    // First sync in the background; the dashboard shows progress.
    api('/api/sync/intervals-icu/sync', { method: 'POST', body: {} }).catch(() => null)
  } catch (e: unknown) {
    error.value = (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? (e as Error).message ?? 'Connection failed.'
  } finally {
    busy.value = false
  }
}

async function next() {
  await refreshOnboardingState()
  await navigateTo('/onboarding/profile')
}
</script>

<template>
  <div class="pt-6">
    <UiMonoLabel class="mb-2">Step 01 · Your data</UiMonoLabel>
    <h1 class="font-display font-extrabold text-[32px] md:text-4xl leading-[0.95] tracking-tight mb-3">Connect your watch.</h1>
    <p class="text-[13.5px] text-mute leading-relaxed mb-6">
      Your coach reads your sessions, sleep and recovery from here. Nothing is shared back except the workouts you choose to send to your watch.
    </p>

    <SettingsGarminSyncCard @connected="refreshOnboardingState" />
    <SettingsGarminImportCard />

    <div class="mt-6">
      <button v-if="!showIntervals" type="button" class="text-[13px] text-mute underline underline-offset-4" @click="showIntervals = true">
        I use intervals.icu instead
      </button>
      <UiCard v-else tight>
        <UiMonoLabel class="mb-2">intervals.icu</UiMonoLabel>
        <p v-if="state?.sources.intervals" class="text-[13.5px] text-positive">Connected. Your first sync is running.</p>
        <form v-else class="space-y-3" @submit.prevent="connectIntervals">
          <p class="text-[12.5px] text-mute">intervals.icu → Settings → Developer settings: your athlete id (starts with "i") and API key.</p>
          <input
            v-model="form.athleteId"
            required
            placeholder="Athlete id, e.g. i123456"
            class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
          />
          <input
            v-model="form.apiKey"
            required
            type="password"
            autocomplete="off"
            placeholder="API key"
            class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
          />
          <p v-if="error" class="text-[12.5px] text-warn font-mono">{{ error }}</p>
          <button type="submit" :disabled="busy" class="w-full py-3 rounded-card-tight font-medium text-sm bg-ink text-bg disabled:opacity-50">
            {{ busy ? 'Connecting…' : 'Connect intervals.icu' }}
          </button>
        </form>
      </UiCard>
    </div>

    <div class="mt-8 flex gap-3">
      <button type="button" class="flex-1 py-3.5 rounded-card-tight font-medium text-sm bg-ink text-bg" @click="next">
        {{ connected ? 'Continue' : 'Continue without data' }}
      </button>
    </div>
    <p v-if="!connected" class="mt-3 text-[12px] text-mute text-center">You can connect later in Settings → Data sources.</p>
  </div>
</template>
