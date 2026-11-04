<script setup lang="ts">
/**
 * A round sports watch running today's workout after "Send to watch": step
 * name, target, countdown and heart rate, with the step's progress around the
 * edge in its zone colour. Time runs `speed`× faster than real time.
 * `bezel` optionally paints seven arcs (the week) around the face.
 */
import type { DemoMode } from '~/utils/landing-demo'
import { todaySession, watchSteps } from '~/utils/landing-app'

const props = withDefaults(defineProps<{ mode?: DemoMode; strained?: boolean; size?: number; speed?: number; bezel?: string[] | null; running?: boolean }>(), {
  mode: 'tri',
  strained: false,
  size: 300,
  speed: 40,
  bezel: null,
  running: true,
})
const session = computed(() => todaySession(props.mode, props.strained))
const steps = computed(() => watchSteps(session.value))
const idx = ref(0)
const left = ref(0)
const buzz = ref(false)
watch(steps, () => {
  idx.value = 0
  left.value = steps.value[0]!.sec
}, { immediate: true })
const step = computed(() => steps.value[idx.value]!)
const hr = computed(() => {
  const base = [0, 116, 132, 146, 161, 171, 178, 182][step.value.z]!
  const into = 1 - left.value / step.value.sec
  return Math.round(base - 8 * Math.exp(-into * 6) + Math.sin(left.value / 7) * 2)
})
const C = 2 * Math.PI * 46
const dash = computed(() => `${(1 - left.value / step.value.sec) * C} ${C}`)
const clock = computed(() => `${Math.floor(left.value / 60)}:${String(Math.floor(left.value % 60)).padStart(2, '0')}`)

let raf = 0
let prev = 0
function tick(now: number) {
  const dt = prev ? (now - prev) / 1000 : 0
  prev = now
  if (props.running) {
    left.value -= dt * props.speed
    if (left.value <= 0) {
      idx.value = (idx.value + 1) % steps.value.length
      left.value = step.value.sec
      buzz.value = true
      setTimeout(() => (buzz.value = false), 450)
    }
  }
  raf = requestAnimationFrame(tick)
}
onMounted(() => {
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) raf = requestAnimationFrame(tick)
})
onBeforeUnmount(() => cancelAnimationFrame(raf))

const arc = (i: number) => {
  const a0 = ((-90 + i * (360 / 7) + 3) * Math.PI) / 180
  const a1 = ((-90 + (i + 1) * (360 / 7) - 3) * Math.PI) / 180
  const r = 49
  const f = (v: number) => Math.round(v * 100) / 100
  return `M${f(50 + Math.cos(a0) * r)} ${f(50 + Math.sin(a0) * r)} A${r} ${r} 0 0 1 ${f(50 + Math.cos(a1) * r)} ${f(50 + Math.sin(a1) * r)}`
}
</script>

<template>
  <div class="ap-w" :class="{ buzz }" :style="{ width: `${size}px`, height: `${size}px`, '--u': `${size / 100}px` }">
    <svg viewBox="0 0 100 100" class="ap-w-ring">
      <template v-if="bezel">
        <path v-for="(c, i) in bezel" :key="i" :d="arc(i)" class="bz" :style="{ stroke: c }" />
      </template>
      <circle cx="50" cy="50" r="46" class="trk" />
      <circle cx="50" cy="50" r="46" class="val" :stroke-dasharray="dash" :style="{ stroke: `var(--ap-z${step.z})` }" />
    </svg>
    <div class="face">
      <small>{{ session.sport }} · step {{ idx + 1 }}/{{ steps.length }}</small>
      <b class="nm">{{ step.name }}</b>
      <span class="tg">{{ step.target }}</span>
      <b class="cl">{{ clock }}</b>
      <span class="hr"><i>♥</i>{{ hr }}</span>
    </div>
  </div>
</template>

<style scoped>
.ap-w {
  position: relative;
  border-radius: 50%;
  background: radial-gradient(circle at 50% 35%, #1a1a1a, #000 70%);
  box-shadow:
    0 0 0 calc(var(--u) * 3) #2a2926,
    0 0 0 calc(var(--u) * 3.6) #3c3a36,
    0 30px 80px -20px rgba(0, 0, 0, 0.8);
  color: #fff;
  font-family: 'Sora', system-ui, sans-serif;
}
.ap-w.buzz {
  animation: ap-buzz 0.45s;
}
@keyframes ap-buzz {
  20%,
  60% {
    transform: translateX(-2px) rotate(-0.6deg);
  }
  40%,
  80% {
    transform: translateX(2px) rotate(0.6deg);
  }
}
.ap-w-ring {
  position: absolute;
  inset: 0;
  transform: rotate(0deg);
}
.ap-w-ring circle {
  fill: none;
  stroke-width: 3;
}
.trk {
  stroke: #222;
}
.val {
  stroke-linecap: round;
  transform: rotate(-90deg);
  transform-origin: 50% 50%;
  transition: stroke 0.4s;
}
.bz {
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
  transition: stroke 0.6s;
}
.face {
  position: absolute;
  inset: 12%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: calc(var(--u) * 1.2);
}
.face small {
  font-family: 'JetBrains Mono', monospace;
  font-size: calc(var(--u) * 3.6);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #9a978f;
}
.nm {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: calc(var(--u) * 8);
  line-height: 1;
}
.tg {
  font-family: 'JetBrains Mono', monospace;
  font-size: calc(var(--u) * 4.4);
  color: #e8e4da;
}
.cl {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 78;
  font-weight: 800;
  font-size: calc(var(--u) * 17);
  line-height: 0.95;
  font-variant-numeric: tabular-nums;
}
.hr {
  font-family: 'JetBrains Mono', monospace;
  font-size: calc(var(--u) * 5);
  color: #ff6a5a;
}
.hr i {
  font-style: normal;
  margin-right: 4px;
}
</style>
