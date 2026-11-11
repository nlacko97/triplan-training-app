<script setup lang="ts">
import { REACTION_ICON } from './icons'
import type { ReactionKind } from '~~/shared/friends'

/**
 * A reaction's mark: `nod` is a little head that actually nods (the
 * runner's nod), the others are line icons. `animate` replays the nod.
 */
withDefaults(defineProps<{ kind: ReactionKind; size?: number; animate?: boolean }>(), { size: 18, animate: false })
</script>

<template>
  <span class="inline-flex items-center justify-center leading-none select-none" :style="{ width: `${size}px`, height: `${size}px` }" aria-hidden="true">
    <svg v-if="kind === 'nod'" viewBox="0 0 24 24" :width="size" :height="size" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <g class="nod-head" :class="{ nodding: animate }">
        <circle cx="12" cy="8.5" r="5" />
        <path d="M9.6 9.6c.7.8 1.5 1.1 2.4 1.1s1.7-.3 2.4-1.1" />
      </g>
      <path d="M5 21c.8-3.4 3.6-5.5 7-5.5s6.2 2.1 7 5.5" />
    </svg>
    <svg v-else viewBox="0 0 24 24" :width="size" :height="size" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path :d="REACTION_ICON[kind]" />
    </svg>
  </span>
</template>

<style scoped>
.nod-head {
  transform-box: view-box;
  transform-origin: 12px 15px;
}
.nodding {
  animation: nod 0.7s cubic-bezier(0.3, 0.7, 0.4, 1);
}
@keyframes nod {
  0%, 100% { transform: rotate(0) translateY(0); }
  25% { transform: translateY(1.6px) rotate(0); }
  45% { transform: translateY(-0.4px); }
  65% { transform: translateY(1.2px); }
}
@media (prefers-reduced-motion: reduce) {
  .nodding { animation: none; }
}
</style>
