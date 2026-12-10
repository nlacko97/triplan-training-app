<script setup lang="ts">
/**
 * The landing hero's phone: a dark handset with a notch around app content
 * (the slot). With `tilt` it leans toward the mouse; a soft halo in --hi
 * sits behind it. Width in px, capped to the container.
 */
const props = withDefaults(
  defineProps<{ tilt?: boolean; width?: number; lean?: number; halo?: boolean; tab?: 'home' | 'plan' | 'coach' | 'calendar' | 'stats' | null }>(),
  { tilt: true, width: 360, lean: -8, halo: true, tab: 'stats' },
)
const TABS = [
  { key: 'home', label: 'Home', d: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z' },
  { key: 'plan', label: 'Plan', d: 'M5 4h14v16H5zM9 4v16M5 9h14' },
  { key: 'coach', label: 'Coach', d: 'M4 5h16v11H9l-5 4z' },
  { key: 'calendar', label: 'Calendar', d: 'M4 6h16v14H4zM4 10h16M8 3v4m8-4v4' },
  { key: 'stats', label: 'Stats', d: 'M5 20V10m5 10V4m5 16v-7m5 7v-4' },
] as const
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
  <div class="hp-wrap">
    <div class="hp" :style="{ width: `${width}px`, transform }">
      <div class="hp-notch" />
      <div class="hp-screen">
        <div class="hp-body"><slot /></div>
        <nav v-if="tab" class="hp-tabs" aria-hidden="true">
          <span v-for="x in TABS" :key="x.key" :class="{ on: tab === x.key }"><svg viewBox="0 0 24 24"><path :d="x.d" /></svg>{{ x.label }}</span>
        </nav>
      </div>
    </div>
    <div v-if="halo" class="hp-halo" />
  </div>
</template>

<style scoped>
.hp-wrap {
  position: relative;
  display: flex;
  justify-content: center;
}
.hp {
  position: relative;
  z-index: 2;
  max-width: 100%;
  padding: 14px;
  border-radius: 50px;
  background: #1a1916;
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.08) inset,
    0 40px 120px -30px rgba(0, 0, 0, 0.75),
    0 0 80px -24px var(--hi, transparent);
  transition:
    transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1),
    box-shadow 1.2s;
}
.hp-notch {
  width: 96px;
  height: 26px;
  margin: 2px auto 8px;
  border-radius: 99px;
  background: #000;
}
.hp-screen {
  display: flex;
  flex-direction: column;
  aspect-ratio: 9 / 18.6;
  border-radius: 38px;
  background: var(--ap-bg);
  color: var(--ap-ink);
  overflow: hidden;
}
.hp-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.hp-tabs {
  display: flex;
  justify-content: space-around;
  padding: 8px 6px 12px;
  border-top: 1px solid var(--ap-line);
  font-family: 'Sora', sans-serif;
  font-size: 9px;
  color: var(--ap-mute);
}
.hp-tabs span {
  display: grid;
  justify-items: center;
  gap: 3px;
}
.hp-tabs span.on {
  color: var(--ap-ink);
}
.hp-tabs svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linejoin: round;
}
.hp-halo {
  position: absolute;
  inset: 8% -6%;
  z-index: 1;
  border-radius: 50%;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--hi, #5fd3b0) 26%, transparent), transparent);
  filter: blur(24px);
  pointer-events: none;
}
@media (max-width: 560px) {
  .hp {
    padding: 10px;
    border-radius: 42px;
  }
  .hp-screen {
    border-radius: 32px;
  }
}
</style>
