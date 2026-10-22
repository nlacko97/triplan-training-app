<script setup lang="ts">
defineProps<{
  title: string
  subtitle?: string
}>()
</script>

<template>
  <header class="pt-5 pb-6">
    <UiMonoLabel class="mb-2">Settings</UiMonoLabel>
    <h1 class="font-display font-extrabold text-[28px] md:text-[34px] leading-[1] tracking-tight">
      {{ title }}
    </h1>
    <p v-if="subtitle" class="text-[13px] text-mute mt-2 leading-relaxed">{{ subtitle }}</p>
  </header>
</template>
