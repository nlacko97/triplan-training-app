<script setup lang="ts">
/**
 * Layout for the onboarding wizard. No nav rail / bottom nav — the wizard owns
 * the screen and has its own step indicator. Returning users hit the wizard via
 * the gate middleware on first run; afterwards the same step pages are reused
 * inside /settings/.
 */
import { stepOrder, stepLabels, isStepDone, refreshOnboardingState, useOnboardingState } from '~/composables/useOnboarding'

const route = useRoute()
const state = useOnboardingState()
// Load before the first render, or the step bars differ between server and client.
if (!state.value) await refreshOnboardingState()

const currentStep = computed(() => {
  const seg = route.path.split('/').filter(Boolean)[1] ?? ''
  return stepOrder.find((s) => s === seg) ?? null
})

const currentIndex = computed(() =>
  currentStep.value ? stepOrder.indexOf(currentStep.value) : -1,
)
</script>

<template>
  <div class="min-h-dvh flex flex-col">
    <header class="px-4 md:px-8 pt-6 pb-4 max-w-mobile md:max-w-2xl w-full mx-auto">
      <div class="flex items-center justify-between mb-6">
        <div class="flex items-center gap-2.5">
          <div
            class="w-9 h-9 rounded-xl bg-ink text-bg flex items-center justify-center font-display font-bold text-[13px]"
          >
            TP
          </div>
          <span class="font-display font-bold tracking-tight text-base">TriPlan</span>
        </div>
        <UiMonoLabel>Setup</UiMonoLabel>
      </div>

      <!-- Step indicator -->
      <ol v-if="currentStep" class="grid grid-cols-4 gap-2">
        <li
          v-for="(s, i) in stepOrder"
          :key="s"
          class="flex flex-col gap-1.5"
        >
          <div
            class="h-1 rounded-full transition-colors"
            :class="[
              i < currentIndex || isStepDone(state, s)
                ? 'bg-ink'
                : i === currentIndex
                  ? 'bg-accent'
                  : 'bg-line',
            ]"
          />
          <div
            class="text-[11px] font-mono uppercase tracking-mono"
            :class="i === currentIndex ? 'text-ink' : 'text-mute-2'"
          >
            <span class="mr-1.5 tabular-nums">0{{ i + 1 }}</span>
            {{ stepLabels[s] }}
          </div>
        </li>
      </ol>
    </header>

    <main class="flex-1 px-4 md:px-8 pb-16 max-w-mobile md:max-w-2xl w-full mx-auto">
      <slot />
    </main>
  </div>
</template>
