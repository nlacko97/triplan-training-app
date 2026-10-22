<script setup lang="ts">
// Apply the stored theme before first paint (no light→dark flash).
useHead({
  meta: [{ name: 'color-scheme', content: 'light dark' }],
  script: [{ key: 'theme-init', innerHTML: THEME_INIT_SCRIPT, tagPosition: 'head' }],
})
</script>

<template>
  <div class="min-h-dvh grain-overlay">
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
    <UiConfirmDialog />
  </div>
</template>
