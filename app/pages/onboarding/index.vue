<script setup lang="ts">
import { refreshOnboardingState, useOnboardingState, stepOrder, isStepDone } from '~/composables/useOnboarding'

definePageMeta({ middleware: 'auth', layout: 'onboarding' })

const user = useCurrentUser()
const state = useOnboardingState()
// Not awaited: only the Start button needs it, and it is there long before a tap.
refreshOnboardingState()

const firstName = computed(() => user.value?.name?.split(' ')[0] ?? 'there')

// Resume to the first step that's not yet complete, or start from the top.
const nextStep = computed(() => stepOrder.find((s) => !isStepDone(state.value, s)) ?? stepOrder[0])

function start() {
  return navigateTo(`/onboarding/${nextStep.value}`)
}
</script>

<template>
  <div class="pt-6">
    <UiMonoLabel class="mb-2">Welcome</UiMonoLabel>
    <h1 class="font-display font-extrabold text-[40px] md:text-5xl leading-[0.95] tracking-tight mb-4">
      Hey {{ firstName }}.<br />Let's set you up.
    </h1>

    <p class="text-[14px] text-mute leading-relaxed mb-6 max-w-prose">
      Four short steps: connect your watch, your profile, your fitness numbers,
      and the races on your calendar. Each one is optional, and you can come
      back to it later from settings.
    </p>

    <UiCard class="mb-3" tight>
      <ol class="space-y-3 text-[13.5px]">
        <li class="flex gap-3">
          <span class="font-mono text-mute-2 tabular-nums">01</span>
          <div>
            <div class="font-medium">Your data</div>
            <div class="text-mute text-[12.5px]">Connect Garmin (or intervals.icu) so your coach can read your training.</div>
          </div>
        </li>
        <li class="flex gap-3">
          <span class="font-mono text-mute-2 tabular-nums">02</span>
          <div>
            <div class="font-medium">Profile</div>
            <div class="text-mute text-[12.5px]">Demographics, history, anything that frames your training.</div>
          </div>
        </li>
        <li class="flex gap-3">
          <span class="font-mono text-mute-2 tabular-nums">03</span>
          <div>
            <div class="font-medium">Metrics</div>
            <div class="text-mute text-[12.5px]">FTP, swim CSS, run threshold pace. Drives every workout target.</div>
          </div>
        </li>
        <li class="flex gap-3">
          <span class="font-mono text-mute-2 tabular-nums">04</span>
          <div>
            <div class="font-medium">Races</div>
            <div class="text-mute text-[12.5px]">Goal events on your calendar — A, B, C priority. Optional.</div>
          </div>
        </li>
      </ol>
    </UiCard>

    <p class="text-[12px] text-mute-2 mb-6">
      Building a plan happens later, when you're ready. It's not part of this setup.
    </p>

    <button
      class="w-full py-3.5 rounded-card-tight font-medium text-sm bg-ink text-bg"
      @click="start"
    >
      Begin setup
    </button>
  </div>
</template>
