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
      Your profile is saved. From here you can browse the dashboard, manage
      races, or — when you're ready — generate a personalised training plan.
      Plan generation is optional and runs whenever you choose.
    </p>

    <UiCard class="mb-3" tight>
      <UiMonoLabel class="mb-2">What's next</UiMonoLabel>
      <ul class="space-y-2 text-[13.5px]">
        <li class="flex gap-2">
          <span class="text-accent">→</span>
          <span>Generate a plan when you're ready — from the dashboard.</span>
        </li>
        <li class="flex gap-2">
          <span class="text-accent">→</span>
          <span>Add or edit races any time from <code class="font-mono text-[12px]">/races</code>.</span>
        </li>
        <li class="flex gap-2">
          <span class="text-accent">→</span>
          <span>Update your numbers in settings — zones refresh automatically.</span>
        </li>
      </ul>
    </UiCard>

    <button
      class="w-full py-3.5 rounded-card-tight font-medium text-sm bg-ink text-bg"
      @click="navigateTo('/')"
    >
      Go to dashboard
    </button>
  </div>
</template>
