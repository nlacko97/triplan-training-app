<script setup lang="ts">
/**
 * Within-session fade sparkline: efficiency factor per tenth of the session,
 * relative to the first tenth (100 = unchanged). A dashed line marks 100.
 */
const props = withDefaults(defineProps<{ values: (number | null)[]; color?: string; width?: number; height?: number }>(), {
  color: 'var(--ink)',
  width: 84,
  height: 24,
})

const path = computed(() => {
  const vs = props.values
  const real = vs.filter((v): v is number => v !== null)
  if (real.length < 3) return null
  const lo = Math.min(...real, 96)
  const hi = Math.max(...real, 104)
  const x = (i: number) => 1 + (i / (vs.length - 1)) * (props.width - 2)
  const y = (v: number) => props.height - 2 - ((v - lo) / (hi - lo)) * (props.height - 4)
  let d = ''
  vs.forEach((v, i) => {
    if (v === null) return
    d += `${d ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
  })
  return { d, base: y(100) }
})
</script>

<template>
  <svg v-if="path" :width="width" :height="height" :viewBox="`0 0 ${width} ${height}`" class="shrink-0" aria-hidden="true">
    <line x1="0" :x2="width" :y1="path.base" :y2="path.base" stroke="var(--line)" stroke-dasharray="2 3" />
    <path :d="path.d" fill="none" :stroke="color" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
  <span v-else class="text-[11px] font-mono text-mute-2">—</span>
</template>
