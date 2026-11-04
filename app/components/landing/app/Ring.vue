<script setup lang="ts">
/** The app's readiness ring (Health page): score, label, arc that fills on change. */
import { READINESS } from '~/utils/landing-app'

const props = withDefaults(defineProps<{ strained?: boolean; size?: number }>(), { strained: false, size: 220 })
const r = computed(() => READINESS[props.strained ? 'strained' : 'rested'])
const C = 2 * Math.PI * 80
const arc = computed(() => `${(r.value.score / 100) * C * 0.82} ${C}`)
</script>

<template>
  <div class="ap-ring" :class="r.tone" :style="{ width: `${size}px`, height: `${size}px`, '--n': `${Math.round(size * 0.3)}px` }">
    <svg viewBox="0 0 200 200">
      <circle cx="100" cy="100" r="80" class="trk" :stroke-dasharray="`${C * 0.82} ${C}`" />
      <circle cx="100" cy="100" r="80" class="val" :stroke-dasharray="arc" />
    </svg>
    <div class="in">
      <small>Readiness</small>
      <b>{{ r.score }}</b>
      <span>{{ r.label }}</span>
    </div>
  </div>
</template>

<style scoped>
.ap-ring {
  position: relative;
  color: var(--ap-ink);
}
.ap-ring.pos {
  --c: var(--ap-pos);
}
.ap-ring.warn {
  --c: var(--ap-warn);
}
svg {
  width: 100%;
  height: 100%;
  transform: rotate(122deg);
}
circle {
  fill: none;
  stroke-width: 14;
  stroke-linecap: round;
}
.trk {
  stroke: var(--ap-line);
}
.val {
  stroke: var(--c);
  transition:
    stroke-dasharray 1.1s cubic-bezier(0.2, 0.8, 0.2, 1),
    stroke 0.6s;
}
.in {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
}
small,
span {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
small {
  color: var(--ap-mute);
}
span {
  color: var(--c);
  transition: color 0.6s;
}
b {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 78;
  font-weight: 800;
  font-size: var(--n);
  line-height: 1;
  color: var(--c);
  transition: color 0.6s;
}
</style>
