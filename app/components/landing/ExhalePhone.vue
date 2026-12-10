<script setup lang="ts">
/**
 * The phone from the original Exhale landing: the plan's week header and the
 * Today card with "Ready for it?" (HRV, sleep, Body Battery, form). `strained`
 * swaps today's session the way a rough night does. Leans toward the mouse
 * (not with reduced motion), with a halo in --hi behind it.
 *
 * "Send to watch" is hidden: Garmin-only athletes can't push workouts to the
 * watch until Garmin approves the Training API.
 */
const props = withDefaults(defineProps<{ strained?: boolean; width?: number; tilt?: boolean; lean?: number; halo?: boolean }>(), {
  strained: false,
  width: 360,
  tilt: true,
  lean: -8,
  halo: true,
})
const t = ref({ x: 0, y: 0 })
function onMove(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return
  t.value = { x: (e.clientX / innerWidth - 0.5) * 10, y: (e.clientY / innerHeight - 0.5) * -8 }
}
onMounted(() => {
  if (props.tilt && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) window.addEventListener('pointermove', onMove)
})
onBeforeUnmount(() => window.removeEventListener('pointermove', onMove))
const transform = computed(() => (props.tilt ? `perspective(1200px) rotateY(${t.value.x + props.lean}deg) rotateX(${t.value.y + 4}deg)` : 'none'))
</script>

<template>
  <div class="xp-wrap">
    <div class="xp" :style="{ width: `${width}px`, transform }">
      <div class="xp-notch" />
      <div class="xp-screen">
        <p class="xp-k">Week 2 of 37 · Base <b>● this week</b></p>
        <p class="xp-h">Block B, week 1</p>
        <LandingAppToday :strained="strained" stack />
      </div>
    </div>
    <div v-if="halo" class="xp-halo" />
  </div>
</template>

<style scoped>
.xp-wrap {
  position: relative;
  display: flex;
  justify-content: center;
}
.xp {
  position: relative;
  z-index: 2;
  max-width: 100%;
  padding: 14px;
  border-radius: 48px;
  background: #1a1916;
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.08) inset,
    0 40px 120px -30px rgba(0, 0, 0, 0.8),
    0 0 80px -20px var(--hi, transparent);
  transition:
    transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1),
    box-shadow 1.2s;
}
.xp-notch {
  width: 96px;
  height: 26px;
  margin: 2px auto 8px;
  border-radius: 99px;
  background: #000;
}
.xp-screen {
  padding: 6px 4px 8px;
  border-radius: 36px;
  background: var(--ap-bg);
  color: var(--ap-ink);
  overflow: hidden;
  text-align: left;
}
.xp-k {
  margin: 10px 14px 2px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.xp-k b {
  color: var(--ap-accent);
  font-weight: 400;
}
.xp-h {
  margin: 0 14px 12px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 22px;
  letter-spacing: -0.02em;
}
.xp-screen :deep(.ap-today) {
  border-radius: 26px;
  padding: 18px 16px;
}
.xp-screen :deep(.ap-watch) {
  display: none;
}
.xp-halo {
  position: absolute;
  inset: 8% 0;
  z-index: 1;
  border-radius: 50%;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--hi, #5fd3b0) 30%, transparent), transparent);
  filter: blur(20px);
  pointer-events: none;
}
@media (max-width: 560px) {
  .xp {
    width: 100% !important;
    padding: 10px;
    border-radius: 40px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .xp {
    transform: none !important;
  }
}
</style>
