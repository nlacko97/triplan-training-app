<script setup lang="ts">
/**
 * Loading placeholder. Pages never block navigation on data: they render at
 * once and show these where content is still on its way.
 *
 * - default: one block; size it with `class` (e.g. `h-40`), rounded like a card.
 * - `card`: a card-shaped block (border + surface) with `lines` text bars inside.
 * - `lines`: N text bars, the last one shorter.
 */
const props = withDefaults(
  defineProps<{
    card?: boolean
    lines?: number
    tight?: boolean
  }>(),
  { card: false, lines: 0, tight: true },
)
const widths = computed(() =>
  Array.from({ length: props.lines }, (_, i) => (i === props.lines - 1 && props.lines > 1 ? '60%' : i % 2 ? '85%' : '100%')),
)
</script>

<template>
  <div
    v-if="card"
    :class="['bg-card border border-line p-5 space-y-3', tight ? 'rounded-card-tight' : 'rounded-card']"
    aria-hidden="true"
  >
    <div class="skeleton h-3 w-24 rounded-full" />
    <div v-for="(w, i) in widths" :key="i" class="skeleton h-3.5 rounded-full" :style="{ width: w }" />
    <slot />
  </div>
  <div v-else-if="lines > 0" class="space-y-2.5" aria-hidden="true">
    <div v-for="(w, i) in widths" :key="i" class="skeleton h-3.5 rounded-full" :style="{ width: w }" />
  </div>
  <div v-else :class="['skeleton', tight ? 'rounded-card-tight' : 'rounded-card']" aria-hidden="true" />
</template>
