<script setup lang="ts">
/**
 * The app's HRV-vs-baseline chart: daily dots, 7-day average, and the
 * 60-day normal band (mean ± 0.75 SD). The last days dip out of the band.
 */
import { HRV, HRV_7D, HRV_BASE } from '~/utils/landing-app'
import { polyline } from '~/utils/landing-demo'

withDefaults(defineProps<{ show?: boolean; height?: number }>(), { show: true, height: 150 })
const W = 600
const H = 150
const lo = 30
const hi = 80
const y = (v: number) => H - ((v - lo) / (hi - lo)) * H
const line = polyline(HRV_7D, W, H, lo, hi)
const dots = HRV.map((d, i) => ({ cx: Math.round((i / (HRV.length - 1)) * W * 10) / 10, cy: Math.round(y(d.hrv) * 10) / 10, low: d.hrv < HRV_BASE.lo }))
const last = HRV_7D[HRV_7D.length - 1]!
const pct = Math.round(((last - HRV_BASE.mean) / HRV_BASE.mean) * 100)
</script>

<template>
  <div class="ap-hrv" :class="{ show }">
    <div class="head">
      <div><small>HRV vs baseline</small><b>{{ Math.round(last) }}<em>ms · 7d avg</em></b></div>
      <span class="tag">{{ pct }}% · below normal</span>
    </div>
    <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" :style="{ height: `${height}px` }">
      <rect x="0" :y="y(HRV_BASE.hi)" :width="W" :height="y(HRV_BASE.lo) - y(HRV_BASE.hi)" class="band" />
      <circle v-for="(d, i) in dots" :key="i" :cx="d.cx" :cy="d.cy" r="2.4" :class="{ low: d.low }" :style="{ transitionDelay: `${i * 0.012}s` }" />
      <polyline :points="line" class="avg" pathLength="1" />
    </svg>
    <div class="leg"><span><i class="l" />7-day avg</span><span><i class="d" />daily</span><span><i class="b" />60-day normal</span></div>
  </div>
</template>

<style scoped>
.ap-hrv {
  padding: 20px 22px 16px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  border-radius: 22px;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 10px;
}
small {
  display: block;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 30px;
}
b em {
  font-style: normal;
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  font-size: 11px;
  color: var(--ap-mute);
  margin-left: 4px;
}
.tag {
  padding: 3px 10px;
  border-radius: 99px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ap-warn);
  background: color-mix(in srgb, var(--ap-warn) 14%, transparent);
  white-space: nowrap;
}
svg {
  display: block;
  width: 100%;
  overflow: visible;
}
.band {
  fill: color-mix(in srgb, var(--ap-pos) 16%, transparent);
}
circle {
  fill: color-mix(in srgb, var(--ap-mute) 70%, transparent);
  opacity: 0;
  transition: opacity 0.4s;
}
circle.low {
  fill: var(--ap-warn);
}
.show circle {
  opacity: 1;
}
.avg {
  fill: none;
  stroke: var(--ap-pos);
  stroke-width: 2.2;
  vector-effect: non-scaling-stroke;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  transition: stroke-dashoffset 1.8s cubic-bezier(0.4, 0, 0.2, 1);
}
.show .avg {
  stroke-dashoffset: 0;
}
.leg {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin-top: 10px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  color: var(--ap-mute);
}
.leg span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.leg i {
  display: inline-block;
}
.leg .l {
  width: 14px;
  height: 2px;
  background: var(--ap-pos);
}
.leg .d {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ap-mute);
}
.leg .b {
  width: 12px;
  height: 8px;
  background: color-mix(in srgb, var(--ap-pos) 25%, transparent);
}
</style>
