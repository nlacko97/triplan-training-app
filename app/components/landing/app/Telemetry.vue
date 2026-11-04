<script setup lang="ts">
/**
 * The app's telemetry panel for one threshold ride: power and heart rate on a
 * shared time axis, rep laps shaded, and a replay head you can drag (or let
 * autoplay) with live readouts. `v-model:at` is the sample index.
 */
import { SESSION, SESSION_LAPS, fmtClock } from '~/utils/landing-app'
import { polyline } from '~/utils/landing-demo'

const props = withDefaults(defineProps<{ autoplay?: boolean; glow?: boolean; compact?: boolean }>(), { autoplay: true, glow: false, compact: false })
const at = defineModel<number>('at', { default: 0 })

const W = 1000
const H = 100
const pw = polyline(SESSION.map((s) => s.power), W, H, 0, 320)
const hr = polyline(SESSION.map((s) => s.hr), W, H, 90, 180)
const end = SESSION[SESSION.length - 1]!.t
const x = (t: number) => (t / end) * 100
const sample = computed(() => SESSION[Math.min(SESSION.length - 1, Math.max(0, at.value))]!)
const lap = computed(() => SESSION_LAPS.find((l) => sample.value.t >= l.from && sample.value.t < l.to) ?? SESSION_LAPS[0]!)

const box = ref<HTMLElement | null>(null)
let dragging = false
let raf = 0
let last = 0
let idleUntil = 0
function seek(e: PointerEvent) {
  const r = box.value!.getBoundingClientRect()
  at.value = Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (SESSION.length - 1))
  idleUntil = performance.now() + 4000
}
function down(e: PointerEvent) {
  dragging = true
  ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
  seek(e)
}
function move(e: PointerEvent) {
  if (dragging) seek(e)
}
function tick(now: number) {
  if (now - last > 40 && now > idleUntil && !dragging) {
    at.value = (at.value + 1) % SESSION.length
    last = now
  }
  raf = requestAnimationFrame(tick)
}
onMounted(() => {
  if (props.autoplay && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) raf = requestAnimationFrame(tick)
  else at.value = Math.round(SESSION.length * 0.42)
})
onBeforeUnmount(() => cancelAnimationFrame(raf))
</script>

<template>
  <div class="ap-tel" :class="{ glow, compact }">
    <div class="ap-tel-head">
      <b>Telemetry</b>
      <span class="chip pw"><i />Power</span><span class="chip hr"><i />Heart rate</span>
      <span class="clock">{{ fmtClock(sample.t) }}</span>
    </div>
    <div class="ap-tel-read">
      <div><small>Lap</small><b>{{ lap.name }}</b></div>
      <div><small>Power</small><b class="pw">{{ sample.power }}<em>W</em></b></div>
      <div><small>Heart rate</small><b class="hr">{{ sample.hr }}<em>bpm</em></b></div>
      <div v-if="!compact"><small>Lap avg</small><b>{{ lap.watts }}<em>W</em> · {{ lap.hr }}<em>bpm</em></b></div>
    </div>
    <div ref="box" class="ap-tel-plot" @pointerdown="down" @pointermove="move" @pointerup="dragging = false" @pointercancel="dragging = false">
      <span v-for="l in SESSION_LAPS.filter((l) => l.rep)" :key="l.name" class="rep" :class="{ on: l.name === lap.name }" :style="{ left: `${x(l.from)}%`, width: `${x(l.to - l.from)}%` }" />
      <small class="lbl">Power</small>
      <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" class="tr">
        <polyline :points="pw" class="pw" />
      </svg>
      <small class="lbl">Heart rate</small>
      <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" class="tr">
        <polyline :points="hr" class="hr" />
      </svg>
      <span class="head" :style="{ left: `${x(sample.t)}%` }"><i /></span>
    </div>
    <div class="ap-tel-axis"><span>0′</span><span>15′</span><span>30′</span><span>45′</span><span>60′</span><span>70′</span></div>
  </div>
</template>

<style scoped>
.ap-tel {
  --pw: var(--ap-pw, #c47a2c);
  --hr: var(--ap-hr, #c23a55);
  padding: 20px 22px 16px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  border-radius: 22px;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.ap-tel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.ap-tel-head b {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 19px;
  margin-right: 6px;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border: 1px solid var(--ap-line);
  border-radius: 99px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.chip i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.chip.pw i {
  background: var(--pw);
}
.chip.hr i {
  background: var(--hr);
}
.clock {
  margin-left: auto;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.ap-tel-read {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin: 16px 0 10px;
}
.compact .ap-tel-read {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.ap-tel-read small {
  display: block;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ap-tel-read b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 22px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ap-tel-read b em {
  font-style: normal;
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  font-size: 10px;
  color: var(--ap-mute);
  margin-left: 2px;
}
.ap-tel-read b.pw {
  color: var(--pw);
}
.ap-tel-read b.hr {
  color: var(--hr);
}
.ap-tel-plot {
  position: relative;
  cursor: ew-resize;
  touch-action: pan-y;
  user-select: none;
}
.lbl {
  display: block;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
  margin-top: 6px;
}
.tr {
  display: block;
  width: 100%;
  height: 74px;
  overflow: visible;
}
.compact .tr {
  height: 56px;
}
.tr polyline {
  fill: none;
  stroke-width: 1.4;
  vector-effect: non-scaling-stroke;
}
.tr .pw {
  stroke: var(--pw);
}
.tr .hr {
  stroke: var(--hr);
}
.glow .tr polyline {
  filter: drop-shadow(0 0 4px currentColor);
}
.glow .tr .pw {
  color: var(--pw);
}
.glow .tr .hr {
  color: var(--hr);
}
.rep {
  position: absolute;
  top: 0;
  bottom: 0;
  background: color-mix(in srgb, var(--ap-ink) 4%, transparent);
  border-radius: 4px;
  transition: background 0.3s;
}
.rep.on {
  background: color-mix(in srgb, var(--ap-ink) 10%, transparent);
}
.head {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  border-left: 1px solid var(--ap-ink);
  pointer-events: none;
}
.head i {
  position: absolute;
  top: -5px;
  left: -5px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--ap-ink);
}
.ap-tel-axis {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  color: var(--ap-mute);
}
@media (max-width: 560px) {
  .ap-tel {
    padding: 16px;
  }
  .ap-tel-read {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .ap-tel-read > div:nth-child(4) {
    display: none;
  }
  .ap-tel-read b {
    font-size: 18px;
  }
}
</style>
