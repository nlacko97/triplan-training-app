<script setup lang="ts">
import { sportColor, sportTint } from '~/utils/sport'
import { beads } from './format'
import type { ApiFeedItem } from '~~/shared/friends'

/**
 * The distance, made visible: one bead per km (run), 5 km (ride), 100 m
 * (swim) or 10 minutes (everything else); the last one can be part-filled.
 * Real numbers only, no route or map.
 */
const props = defineProps<{ item: Pick<ApiFeedItem, 'sport' | 'distanceM' | 'movingTimeSec'> }>()
const b = computed(() => beads(props.item))
const color = computed(() => sportColor(props.item.sport))
const shape = computed(() => (props.item.sport === 'swim' ? 'lane' : props.item.sport === 'bike' ? 'wheel' : 'dot'))
</script>

<template>
  <div v-if="b" class="beads">
    <div class="flex flex-wrap gap-[3px]" role="img" :aria-label="`${b.full + (b.partial ? 1 : 0)} beads, each ${b.unit}`">
      <span
        v-for="n in b.full"
        :key="n"
        class="bead"
        :class="shape"
        :style="{ background: color, animationDelay: `${Math.min(n, 40) * 14}ms` }"
      />
      <span
        v-if="b.partial"
        class="bead"
        :class="shape"
        :style="{
          background: `linear-gradient(90deg, ${color} ${b.partial * 100}%, ${sportTint(item.sport, 0.18)} ${b.partial * 100}%)`,
          animationDelay: `${Math.min(b.full + 1, 40) * 14}ms`,
        }"
      />
    </div>
    <div class="mt-1.5 flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-mono text-mute-2">
      <span class="bead legend" :class="shape" :style="{ background: color }" aria-hidden="true" />= {{ b.unit }}
    </div>
  </div>
</template>

<style scoped>
.bead {
  display: block;
  width: 10px;
  height: 10px;
  border-radius: 999px;
  animation: bead-in 0.38s cubic-bezier(0.2, 1.5, 0.4, 1) both;
}
.bead.lane {
  width: 14px;
  height: 6px;
  border-radius: 2px;
  margin-top: 2px;
  margin-bottom: 2px;
}
.bead.wheel {
  width: 12px;
  height: 12px;
}
.bead.legend {
  animation: none;
  transform: scale(0.8);
  margin: 0;
}
@keyframes bead-in {
  from { transform: scale(0); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .bead { animation: none; }
}
</style>
