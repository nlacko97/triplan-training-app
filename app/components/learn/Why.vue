<script setup lang="ts">
/**
 * Small "Why?" link from a number or verdict in the app to the Learn article
 * behind it. Slugs are hard-coded at the call site; tests/unit/learnWhy.test.ts
 * checks every one points at a published article.
 */
withDefaults(defineProps<{ slug: string; label?: string }>(), { label: 'Why?' })
</script>

<template>
  <NuxtLink
    :to="`/learn/${slug}`"
    class="inline-block text-[11px] font-mono uppercase tracking-mono text-mute underline decoration-line underline-offset-4 hover:text-ink focus-coral"
  >
    {{ label }} →
  </NuxtLink>
</template>
