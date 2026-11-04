<script setup lang="ts">
/**
 * The app's workout-structure strip: one block per step, width by minutes,
 * height and colour by zone. `progress` (0–1) dims what hasn't happened yet.
 */
import type { Step } from '~/utils/landing-app'

const props = withDefaults(defineProps<{ steps: Step[]; height?: number; progress?: number | null }>(), { height: 44, progress: null })

const total = computed(() => props.steps.reduce((a, s) => a + s.min, 0))
const blocks = computed(() => {
  let x = 0
  return props.steps.map((s, i) => {
    const w = (s.min / total.value) * 100
    const b = { i, x, w, h: Math.min(1, 0.25 + (s.z - 1) * 0.17), z: s.z }
    x += w
    return b
  })
})
</script>

<template>
  <div class="ap-st" :style="{ height: `${height}px` }">
    <span
      v-for="b in blocks"
      :key="b.i"
      class="ap-st-b"
      :class="{ ahead: progress !== null && b.x / 100 > progress }"
      :style="{ left: `${b.x}%`, width: `calc(${b.w}% - 1px)`, height: `${b.h * 100}%`, background: `var(--ap-z${b.z})`, transitionDelay: `${b.i * 0.025}s` }"
    />
  </div>
</template>

<style scoped>
.ap-st {
  position: relative;
}
.ap-st-b {
  position: absolute;
  bottom: 0;
  border-radius: 2px 2px 0 0;
  transition:
    height 0.6s cubic-bezier(0.2, 0.8, 0.2, 1),
    opacity 0.3s;
}
.ap-st-b.ahead {
  opacity: 0.28;
}
</style>
