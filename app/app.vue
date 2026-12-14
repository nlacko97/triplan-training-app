<script setup lang="ts">
// Apply the stored theme before first paint (no light→dark flash).
useHead({
  meta: [{ name: 'color-scheme', content: 'light dark' }],
  script: [{ key: 'theme-init', innerHTML: THEME_INIT_SCRIPT, tagPosition: 'head' }],
})
</script>

<template>
  <div class="min-h-dvh grain-overlay">
    <!-- Thin top bar while a route loads (pages render at once and fill in; this covers the chunk fetch). -->
    <NuxtLoadingIndicator color="rgb(var(--c-accent))" :height="2" :throttle="120" />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
    <UiConfirmDialog />
  </div>
</template>
