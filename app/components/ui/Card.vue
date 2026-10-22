<script setup lang="ts">
/**
 * Surface card. `tight` swaps the 22px hero radius for the 16px secondary radius.
 */
defineProps<{
  tight?: boolean
  padding?: string
}>()
</script>

<template>
  <div
    :class="[
      'relative bg-card border border-line',
      tight ? 'rounded-card-tight' : 'rounded-card',
      padding ?? 'p-5',
    ]"
  >
    <slot />
  </div>
</template>
