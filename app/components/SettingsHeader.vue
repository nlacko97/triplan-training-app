<script setup lang="ts">
withDefaults(
  defineProps<{
    title: string
    subtitle?: string
    /** Show the way back to the main Settings list (off on that list itself). */
    back?: boolean
  }>(),
  { subtitle: undefined, back: true },
)
</script>

<template>
  <header class="pt-5 pb-6">
    <NuxtLink
      v-if="back"
      to="/settings"
      class="inline-flex items-center gap-1 mb-3 -ml-1 px-1 rounded text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition focus-coral"
    >
      <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
      Settings
    </NuxtLink>
    <UiMonoLabel v-else class="mb-2">Settings</UiMonoLabel>
    <h1 class="font-display font-extrabold text-[28px] md:text-[34px] leading-[1] tracking-tight">
      {{ title }}
    </h1>
    <p v-if="subtitle" class="text-[13px] text-mute mt-2 leading-relaxed">{{ subtitle }}</p>
  </header>
</template>
