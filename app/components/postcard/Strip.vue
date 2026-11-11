<script setup lang="ts">
/** The session's shape: lap bars for structured sessions, an intensity skyline for steady ones. */
import type { StructureBar } from './format'

defineProps<{
  bars: StructureBar[] | null
  profileD: string
  w: number
  h: number
  stroke: string
  faint: (alpha: number) => string
}>()
</script>

<template>
  <svg :viewBox="`0 0 ${w} ${h}`" :width="w" :height="h" role="img" aria-label="Session structure">
    <line x1="0" :y1="h - 1" :x2="w" :y2="h - 1" :stroke="faint(0.35)" stroke-width="2" />
    <template v-if="bars">
      <rect
        v-for="(b, i) in bars"
        :key="i"
        :x="b.x0 * w + 2"
        :y="h - b.h * h"
        :width="Math.max(3, (b.x1 - b.x0) * w - 4)"
        :height="b.h * h"
        rx="5"
        :fill="b.work ? stroke : faint(0.3)"
      />
    </template>
    <path v-else :d="profileD" :fill="faint(0.32)" :stroke="stroke" stroke-width="4" stroke-linejoin="round" />
  </svg>
</template>
