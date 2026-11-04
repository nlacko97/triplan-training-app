<script setup lang="ts">
/**
 * The app's fitness chart: fitness (CTL) climbing through a block, fatigue
 * (ATL) above it, form (TSB) as bars underneath. Lines draw in when shown.
 */
import { FITNESS } from '~/utils/landing-app'
import { polyline } from '~/utils/landing-demo'

withDefaults(defineProps<{ show?: boolean; height?: number }>(), { show: true, height: 170 })
const W = 600
const H = 150
const ctl = polyline(FITNESS.map((f) => f.ctl), W, H, 30, 110)
const atl = polyline(FITNESS.map((f) => f.atl), W, H, 30, 110)
const bars = FITNESS.filter((_, i) => i % 2 === 0).map((f, k) => ({ x: Math.round(((k * 2) / (FITNESS.length - 1)) * W * 10) / 10, v: f.tsb }))
const last = FITNESS[FITNESS.length - 1]!
</script>

<template>
  <div class="ap-fit" :class="{ show }">
    <div class="h">
      <div><small>Fitness</small><b>{{ Math.round(last.ctl) }}<em>CTL</em></b></div>
      <div><small>Fatigue</small><b class="a">{{ Math.round(last.atl) }}<em>ATL</em></b></div>
      <div><small>Form</small><b class="f">{{ Math.round(last.tsb) }}<em>TSB</em></b></div>
    </div>
    <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" :style="{ height: `${height}px` }">
      <polyline :points="atl" class="atl" pathLength="1" />
      <polyline :points="ctl" class="ctl" pathLength="1" />
    </svg>
    <svg :viewBox="`0 -30 ${W} 60`" preserveAspectRatio="none" class="tsb">
      <line x1="0" x2="600" y1="0" y2="0" />
      <rect v-for="b in bars" :key="b.x" :x="b.x" :y="b.v < 0 ? 0 : -b.v" width="3" :height="Math.abs(b.v)" :class="{ neg: b.v < 0 }" />
    </svg>
    <div class="ax"><span>May</span><span>Jun</span><span>Jul</span><span>Aug</span><span>Sep</span><span>Oct</span></div>
  </div>
</template>

<style scoped>
.ap-fit {
  padding: 18px 20px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.h {
  display: flex;
  gap: 28px;
  margin-bottom: 8px;
}
small {
  display: block;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 24px;
}
b em {
  font-style: normal;
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  font-size: 10px;
  color: var(--ap-mute);
  margin-left: 3px;
}
b.a {
  color: var(--ap-accent);
}
b.f {
  color: var(--ap-warn);
}
svg {
  display: block;
  width: 100%;
  overflow: visible;
}
polyline {
  fill: none;
  vector-effect: non-scaling-stroke;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  transition: stroke-dashoffset 2s cubic-bezier(0.4, 0, 0.2, 1);
}
.ctl {
  stroke: var(--ap-ink);
  stroke-width: 2.2;
}
.atl {
  stroke: color-mix(in srgb, var(--ap-accent) 60%, transparent);
  stroke-width: 1.2;
}
.show polyline {
  stroke-dashoffset: 0;
}
.tsb {
  height: 44px;
  margin-top: 6px;
}
.tsb line {
  stroke: var(--ap-line);
  vector-effect: non-scaling-stroke;
}
.tsb rect {
  fill: var(--ap-pos);
  opacity: 0;
  transition: opacity 0.6s 1.4s;
}
.tsb rect.neg {
  fill: var(--ap-warn);
}
.show .tsb rect {
  opacity: 0.8;
}
.ax {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  color: var(--ap-mute);
}
</style>
