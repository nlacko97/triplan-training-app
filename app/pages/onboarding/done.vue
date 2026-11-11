<script setup lang="ts">
definePageMeta({ middleware: 'auth', layout: 'onboarding' })

const user = useCurrentUser()
const firstName = computed(() => user.value?.name?.split(' ')[0] ?? 'there')
</script>

<template>
  <div class="pt-10">
    <UiChipLabel tone="accent" dot class="mb-4">Setup complete</UiChipLabel>

    <h1 class="font-display font-extrabold text-[42px] md:text-5xl leading-[0.95] tracking-tight mb-4">
      You're in, {{ firstName }}.
    </h1>

    <p class="text-[14px] text-mute leading-relaxed mb-6 max-w-prose">
      Last step: your first plan. Your coach builds the season outline toward your A race, then writes one week at a time
      around your real life. You review every week before it lands on your watch.
    </p>

    <UiCard class="mb-3" tight>
      <UiMonoLabel class="mb-2">How it works</UiMonoLabel>
      <ul class="space-y-2 text-[13.5px]">
        <li class="flex gap-2">
          <span class="text-accent">→</span>
          <span>Tell it your available days and hours; it shapes the blocks to your race.</span>
        </li>
        <li class="flex gap-2">
          <span class="text-accent">→</span>
          <span>Each Sunday it drafts next week from how you actually trained.</span>
        </li>
        <li class="flex gap-2">
          <span class="text-accent">→</span>
          <span>Ask the coach anything, any time: a session, your recovery, a change of plans.</span>
        </li>
      </ul>
    </UiCard>

    <ClientOnly>
      <LearnStartHere class="mb-4" />
    </ClientOnly>

    <button class="w-full py-3.5 rounded-card-tight font-medium text-sm bg-ink text-bg" @click="navigateTo('/plan')">
      Build my plan
    </button>
    <button class="w-full mt-2 py-3 text-sm text-mute" @click="navigateTo('/')">Skip for now, go to the dashboard</button>
  </div>
</template>
