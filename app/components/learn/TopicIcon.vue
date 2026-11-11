<script setup lang="ts">
/** A simple line icon per Learn topic (section). */
import type { LearnSectionId } from '~~/shared/learn/schema'

const props = withDefaults(defineProps<{ id: LearnSectionId; size?: number }>(), { size: 20 })

const PATHS: Record<LearnSectionId, string> = {
  'start-here': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm3.5-12.5-2 5-5 2 2-5z',
  'your-data': 'M4 20V11m6 9V5m6 15v-7m5 7H3',
  methodology: 'M12 3 2 8l10 5 10-5zM2 13l10 5 10-5',
  recovery: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
  nutrition: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z',
  racing: 'M5 21V4h11l-2 4 2 4H5',
  mind: 'M9 18h6m-5 3h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z',
  gear: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z',
  myths: 'M9.1 9a3 3 0 1 1 4.2 2.7c-.8.4-1.3 1.2-1.3 2.1V15m0 3.5v.5',
}
</script>

<template>
  <svg :width="props.size" :height="props.size" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="PATHS[props.id]" />
  </svg>
</template>
