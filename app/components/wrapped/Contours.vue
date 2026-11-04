<script setup lang="ts">
/** Topographic rings: the quiet texture behind every slide. Deterministic per seed. */
import { seeded } from './format'

const props = withDefaults(defineProps<{ seed?: number; rings?: number; cx?: number; cy?: number }>(), {
  seed: 1,
  rings: 11,
  cx: 820,
  cy: 330,
})

const paths = computed(() => {
  const rnd = seeded(props.seed * 7919)
  const phases = Array.from({ length: 4 }, () => rnd() * Math.PI * 2)
  const amps = [0.1, 0.07, 0.045, 0.03]
  return Array.from({ length: props.rings }, (_, i) => {
    const base = 90 + i * 118
    const pts: string[] = []
    const steps = 96
    for (let k = 0; k <= steps; k++) {
      const a = (k / steps) * Math.PI * 2
      let wob = 1
      for (let j = 0; j < 4; j++) wob += amps[j]! * Math.sin(a * (j + 2) + phases[j]! + i * 0.35)
      const r = base * wob
      pts.push(`${(props.cx + Math.cos(a) * r * 1.15).toFixed(1)},${(props.cy + Math.sin(a) * r).toFixed(1)}`)
    }
    return `M${pts.join('L')}Z`
  })
})
</script>

<template>
  <svg viewBox="0 0 1080 1920" preserveAspectRatio="xMidYMid slice" class="pointer-events-none" aria-hidden="true">
    <path v-for="(d, i) in paths" :key="i" :d="d" fill="none" stroke="currentColor" stroke-width="2.4" :opacity="0.07 + (i % 3 === 0 ? 0.05 : 0)" />
  </svg>
</template>
