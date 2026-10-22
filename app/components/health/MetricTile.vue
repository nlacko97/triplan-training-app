<script setup lang="ts">
/**
 * Wellness metric tile — large value, unit, sparkline trail, % delta vs.
 * the first half of the window. Drives the health page grid.
 */
import Sparkline from './Sparkline.vue'

const props = defineProps<{
  label: string
  value: string | number
  unit?: string
  values: (number | null)[]
  color?: string
  lowerIsBetter?: boolean
}>()

const delta = computed(() => {
  const v = props.values.filter((x): x is number => x !== null)
  if (v.length < 4) return null
  const half = Math.floor(v.length / 2)
  const first = v.slice(0, half)
  const second = v.slice(half)
  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length
  const a = avg(first)
  const b = avg(second)
  if (a === 0) return null
  return ((b - a) / a) * 100
})

const tone = computed(() => {
  if (delta.value === null) return 'mute'
  const positive = props.lowerIsBetter ? delta.value < 0 : delta.value > 0
  if (Math.abs(delta.value) < 1.5) return 'mute'
  return positive ? 'positive' : 'warn'
})
</script>

<template>
  <div class="card-tight p-4 flex flex-col justify-between min-h-[150px]">
    <div>
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1.5">
        {{ label }}
      </div>
      <div class="flex items-baseline gap-1.5">
        <div class="font-display font-extrabold text-[28px] leading-none">{{ value }}</div>
        <div v-if="unit" class="text-[11px] font-mono text-mute">{{ unit }}</div>
      </div>
      <div
        v-if="delta !== null"
        class="text-[11px] font-mono mt-2"
        :class="{
          'text-positive': tone === 'positive',
          'text-warn': tone === 'warn',
          'text-mute': tone === 'mute',
        }"
      >
        {{ delta > 0 ? '+' : '' }}{{ delta.toFixed(1) }}% vs prior half
      </div>
      <div v-else class="text-[11px] font-mono mt-2 text-mute-2">—</div>
    </div>
    <div class="mt-3 h-[44px]">
      <Sparkline :values="values" :color="color ?? 'var(--ink)'" :height="44" />
    </div>
  </div>
</template>
