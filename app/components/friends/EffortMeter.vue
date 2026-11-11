<script setup lang="ts">
import { EFFORT_GAUGE, effortBand, effortCuts, effortPosition } from './format'

/** IF as plain words on a five-zone strip (sport-specific cut-offs), with a marker. Only for `sessions_load` shares. */
const props = defineProps<{ intensity: number; sport: string }>()
const band = computed(() => effortBand(props.intensity, props.sport))
const pos = computed(() => effortPosition(props.intensity))
// Zone widths on the gauge from this sport's cut-offs.
const ZONES = computed(() => {
  const edges = [EFFORT_GAUGE.min, ...effortCuts(props.sport), EFFORT_GAUGE.max]
  const span = EFFORT_GAUGE.max - EFFORT_GAUGE.min
  return edges.slice(1).map((e, i) => ({ z: i + 1, w: (e - edges[i]!) / span }))
})
</script>

<template>
  <div v-if="band" class="min-w-[150px]">
    <div class="flex items-baseline justify-between gap-3">
      <span class="text-[10.5px] font-mono uppercase tracking-mono text-mute-2">Effort</span>
      <span class="inline-flex items-center gap-1.5 text-[12.5px] font-medium">
        <span class="h-2 w-2 rounded-full" :style="{ background: `var(--zone-${band.zone})` }" aria-hidden="true" />
        {{ band.label }} <span class="whitespace-nowrap text-mute tabular-nums font-normal">· IF {{ intensity.toFixed(2) }}</span>
      </span>
    </div>
    <div class="relative mt-1.5 h-2">
      <div class="absolute inset-0 flex gap-[2px] overflow-hidden rounded-full">
        <span
          v-for="zz in ZONES"
          :key="zz.z"
          class="h-full"
          :style="{ width: `${zz.w * 100}%`, background: `var(--zone-${zz.z})`, opacity: zz.z === band.zone ? 1 : 0.28 }"
        />
      </div>
      <span
        class="marker absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.5px] bg-surface"
        :style="{ left: `${pos * 100}%`, borderColor: `var(--zone-${band.zone})` }"
        aria-hidden="true"
      />
    </div>
  </div>
</template>

<style scoped>
.marker {
  animation: slide 0.7s cubic-bezier(0.2, 1.2, 0.4, 1) both;
}
@keyframes slide {
  from { left: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .marker { animation: none; }
}
</style>
