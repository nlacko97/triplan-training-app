<script setup lang="ts">
import type { SportType } from '~~/shared/types/activity'

defineProps<{
  sport: SportType
  size?: 'xs' | 'sm' | 'md'
}>()

const sportClass: Record<SportType, string> = {
  swim: 'bg-sport-swim',
  bike: 'bg-sport-bike',
  run: 'bg-sport-run',
  strength: 'bg-sport-strength',
  ski: 'bg-sport-other',
  basketball: 'bg-sport-other',
  climbing: 'bg-sport-other',
  other: 'bg-sport-other',
}
</script>

<template>
  <span
    class="inline-block rounded-full shrink-0"
    :class="[
      sportClass[sport],
      size === 'xs' && 'w-1 h-1',
      size === 'md' && 'w-2 h-2',
      (!size || size === 'sm') && 'w-1.5 h-1.5',
    ]"
  />
</template>
