<script setup lang="ts">
/** One card from the app's Records page: big best, where and when, a sparkline of past bests. */
import type { RecordCard } from '~/utils/landing-app'
import { polyline } from '~/utils/landing-demo'

const props = withDefaults(defineProps<{ rec: RecordCard; show?: boolean }>(), { show: true })
const pts = computed(() => polyline(props.rec.spark, 200, 40))
const last = computed(() => pts.value.split(' ').at(-1)!.split(',').map(Number))
</script>

<template>
  <div class="ap-rc" :class="{ show }" :style="{ '--sc': `var(--ap-${rec.sport})` }">
    <div class="h"><span>{{ rec.label }}</span><span class="b" :class="{ sb: rec.badge !== 'All-time' }">{{ rec.badge }}</span></div>
    <p class="v">{{ rec.value }}<small v-if="rec.sub"> {{ rec.sub }}</small></p>
    <p class="w">{{ rec.where }}<br /><span>{{ rec.date }}</span></p>
    <div class="sp">
      <svg viewBox="0 0 200 40" preserveAspectRatio="none"><polyline :points="pts" pathLength="1" /></svg>
      <i :style="{ left: `${(last[0]! / 200) * 100}%`, top: `${(last[1]! / 40) * 100}%` }" />
    </div>
  </div>
</template>

<style scoped>
.ap-rc {
  padding: 16px 18px;
  border-radius: 18px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.h {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.b {
  padding: 3px 8px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--ap-accent) 14%, transparent);
  color: var(--ap-accent);
}
.b.sb {
  background: color-mix(in srgb, var(--ap-warn) 16%, transparent);
  color: var(--ap-warn);
}
.v {
  margin: 10px 0 6px;
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 30px;
  letter-spacing: -0.01em;
}
.v small {
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  font-size: 11px;
  color: var(--ap-mute);
}
.w {
  margin: 0 0 10px;
  font-size: 12px;
  line-height: 1.35;
}
.w span {
  color: var(--ap-mute);
}
.sp {
  position: relative;
  height: 40px;
  margin: 0 4px;
}
svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.sp i {
  position: absolute;
  width: 8px;
  height: 8px;
  margin: -4px 0 0 -4px;
  border-radius: 50%;
  background: var(--sc);
  opacity: 0;
  transition: opacity 0.4s 1.2s;
}
.show .sp i {
  opacity: 1;
}
polyline {
  fill: none;
  stroke: var(--sc);
  stroke-width: 1.6;
  vector-effect: non-scaling-stroke;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  transition: stroke-dashoffset 1.4s cubic-bezier(0.4, 0, 0.2, 1);
}
.show polyline {
  stroke-dashoffset: 0;
}
</style>
