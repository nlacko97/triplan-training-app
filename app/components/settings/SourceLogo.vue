<script setup lang="ts">
/**
 * Official app icons of the two data sources (public/logos): the Garmin delta
 * and the intervals.icu icon. Garmin's mark is black, so it sits on a white tile
 * to stay visible in dark mode.
 */
withDefaults(defineProps<{ source: 'garmin' | 'intervals'; size?: number }>(), { size: 40 })
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl ring-1 ring-line"
    :class="source === 'garmin' ? 'bg-white' : ''"
    :style="{ width: `${size}px`, height: `${size}px` }"
  >
    <img
      :src="source === 'garmin' ? '/logos/garmin.png' : '/logos/intervals.png'"
      :alt="source === 'garmin' ? 'Garmin' : 'intervals.icu'"
      :width="size"
      :height="size"
      class="h-full w-full object-contain"
      :class="source === 'garmin' ? 'p-[18%]' : ''"
      draggable="false"
    />
  </span>
</template>
