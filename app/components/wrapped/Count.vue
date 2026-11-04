<script setup lang="ts">
/** A number that counts up when its slide becomes active. Final value when exporting or reduced motion. */
import { WRAPPED_HOST, fmtDec, fmtInt } from './format'

const props = withDefaults(defineProps<{ value: number; decimals?: number; duration?: number }>(), { decimals: 0, duration: 1300 })

const host = inject(WRAPPED_HOST, { active: ref(true), exporting: false })
const shown = ref(props.value)
let raf = 0

function reduced() {
  return import.meta.client && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
function run() {
  cancelAnimationFrame(raf)
  if (host.exporting || reduced()) {
    shown.value = props.value
    return
  }
  const t0 = performance.now()
  const tick = (now: number) => {
    const p = Math.min(1, (now - t0) / props.duration)
    shown.value = props.value * (1 - Math.pow(1 - p, 4))
    if (p < 1) raf = requestAnimationFrame(tick)
  }
  shown.value = 0
  raf = requestAnimationFrame(tick)
}
watch(
  () => host.active.value,
  (on) => {
    if (on) run()
    else if (!host.exporting && !reduced()) shown.value = 0
  },
  { immediate: true },
)
watch(() => props.value, () => host.active.value && run())
onBeforeUnmount(() => cancelAnimationFrame(raf))

const text = computed(() => (props.decimals ? fmtDec(shown.value, props.decimals) : fmtInt(shown.value)))
</script>

<template>
  <span class="tnum">{{ text }}</span>
</template>
