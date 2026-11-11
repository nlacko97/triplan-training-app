<script setup lang="ts">
/** The "not medical advice" line every health and nutrition article carries (::medical-note … ::). */
defineProps<{ html: string | null }>()
</script>

<template>
  <aside class="my-6 flex gap-3 rounded-card-tight border border-warn/40 bg-warn-soft px-4 py-3.5" aria-label="Health note">
    <svg viewBox="0 0 24 24" class="mt-0.5 h-4 w-4 shrink-0 text-warn" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
    <!-- eslint-disable-next-line vue/no-v-html -- server-rendered by shared/learn/render.ts (escape-first) -->
    <div v-if="html" class="learn-prose learn-prose--note min-w-0" v-html="html" />
  </aside>
</template>
