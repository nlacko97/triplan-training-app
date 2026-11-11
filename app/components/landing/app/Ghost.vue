<script setup lang="ts">
/**
 * The activity replay's ghost: today's run and the same loop six weeks ago,
 * two dots racing round the route with the gap read out. The route is drawn
 * as a shape only (no map, no coordinates).
 */
const props = withDefaults(defineProps<{ running?: boolean }>(), { running: true })
const D = 'M60 150 C 40 80, 120 30, 200 50 S 330 40, 360 100 S 330 200, 250 190 S 120 230, 60 150 Z'
const path = ref<SVGPathElement | null>(null)
const me = ref({ x: 60, y: 150 })
const ghost = ref({ x: 60, y: 150 })
const gap = ref(0)
const km = ref(0)
let raf = 0
let t0 = 0
function frame(now: number) {
  const p = path.value
  if (!p) return
  if (!t0) t0 = now
  const L = p.getTotalLength()
  const s = ((now - t0) / 9000) % 1
  const sg = s * 0.94 // ghost ran 5:31 vs 5:12 today, ~6% slower
  const a = p.getPointAtLength(s * L)
  const b = p.getPointAtLength(sg * L)
  me.value = { x: a.x, y: a.y }
  ghost.value = { x: b.x, y: b.y }
  km.value = Math.round(s * 8.4 * 10) / 10
  gap.value = Math.round(km.value * 19)
  if (props.running) raf = requestAnimationFrame(frame)
}
watch(() => props.running, (r) => r && (raf = requestAnimationFrame(frame)))
onMounted(() => (raf = requestAnimationFrame(frame)))
onBeforeUnmount(() => cancelAnimationFrame(raf))
</script>

<template>
  <div class="ap-gh">
    <div class="h">
      <div><small>Replay · compare with…</small><b>River loop, 8.4 km</b></div>
      <div class="gap"><small>Gap at {{ km.toFixed(1) }} km</small><b>{{ gap }} s ahead</b></div>
    </div>
    <svg viewBox="0 0 420 240">
      <path ref="path" :d="D" class="rt" />
      <circle :cx="ghost.x" :cy="ghost.y" r="7" class="gd" />
      <circle :cx="me.x" :cy="me.y" r="8" class="md" />
      <circle :cx="me.x" :cy="me.y" r="16" class="mh" />
    </svg>
    <div class="leg"><span class="m"><i />Today · 5:12 /km</span><span class="g"><i />26 Sep · 5:31 /km</span></div>
  </div>
</template>

<style scoped>
.ap-gh {
  padding: 18px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.h {
  display: flex;
  justify-content: space-between;
  gap: 10px;
}
.h b {
  display: block;
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 17px;
}
.gap {
  text-align: right;
}
.gap b {
  color: var(--ap-pos);
  font-variant-numeric: tabular-nums;
}
svg {
  display: block;
  width: 100%;
  height: auto;
  margin: 6px 0;
}
.rt {
  fill: none;
  stroke: var(--ap-line);
  stroke-width: 10;
  stroke-linejoin: round;
}
.gd {
  fill: var(--ap-mute);
  opacity: 0.7;
}
.md {
  fill: var(--ap-run);
}
.mh {
  fill: none;
  stroke: var(--ap-run);
  stroke-width: 2;
  opacity: 0.35;
}
.leg {
  display: flex;
  gap: 16px;
  font-size: 12px;
  color: var(--ap-ink2);
}
.leg span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.leg i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--ap-run);
}
.leg .g i {
  background: var(--ap-mute);
}
</style>
