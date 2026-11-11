<script setup lang="ts">
/**
 * The Friends tab's Squad pulse: the week so far for you and the friends who
 * share with you. One combined number, the week as a heartbeat trace with a
 * "now" dot, then a sport ring and hours per athlete.
 */
import { SQUAD, SQUAD_TRACE } from '~/utils/landing-more'
withDefaults(defineProps<{ show?: boolean }>(), { show: true })
const total = SQUAD.reduce((a, p) => a + p.h, 0)
const R = 20
const C = 2 * Math.PI * R
function ring(mix: Record<string, number>) {
  let off = 0
  return Object.entries(mix).map(([sport, f]) => {
    const len = Math.max(0, f * C - 2)
    const seg = { sport, dash: `${len} ${C - len}`, off: -off }
    off += f * C
    return seg
  })
}
const max = Math.max(...SQUAD_TRACE)
// heartbeat: a spike per day sized by minutes
const trace = (() => {
  const pts: string[] = ['0,40']
  SQUAD_TRACE.forEach((m, i) => {
    const x = 20 + i * 50
    const h = (m / max) * 34
    pts.push(`${x - 8},40`, `${x - 3},${40 - h}`, `${x + 2},${44 + h * 0.25}`, `${x + 7},40`)
  })
  pts.push('180,40')
  return pts.join(' ')
})()
</script>

<template>
  <div class="ap-pu" :class="{ show }">
    <div class="h"><small>Squad pulse · this week</small><b>{{ Math.floor(total) }}h {{ Math.round((total % 1) * 60) }}m</b><span>together so far</span></div>
    <svg viewBox="0 0 340 50" preserveAspectRatio="none" class="tr">
      <polyline :points="trace" pathLength="1" />
      <line x1="180" y1="40" x2="340" y2="40" class="fut" />
      <circle cx="180" cy="40" r="4" class="now" />
    </svg>
    <div class="days"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span class="f">Fri</span><span class="f">Sat</span><span class="f">Sun</span></div>
    <div class="ppl">
      <div v-for="p in SQUAD" :key="p.who" class="p">
        <svg viewBox="0 0 50 50">
          <circle cx="25" cy="25" :r="R" class="bg" />
          <circle v-for="s in ring(p.mix)" :key="s.sport" cx="25" cy="25" :r="R" class="seg" :stroke="`var(--ap-${s.sport})`" :stroke-dasharray="s.dash" :stroke-dashoffset="s.off" />
        </svg>
        <i :style="{ background: `hsl(${p.hue} 55% 55%)` }">{{ p.initials }}</i>
        <b>{{ p.h }}h</b>
        <small>{{ p.who }}</small>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ap-pu {
  padding: 18px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
small,
.days {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.h {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
}
.h small {
  width: 100%;
}
.h b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 30px;
  letter-spacing: -0.02em;
}
.h span {
  font-size: 12px;
  color: var(--ap-mute);
}
.tr {
  display: block;
  width: 100%;
  height: 50px;
  margin-top: 8px;
}
.tr polyline {
  fill: none;
  stroke: var(--ap-accent);
  stroke-width: 2;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  transition: stroke-dashoffset 1.6s ease-out;
}
.show .tr polyline {
  stroke-dashoffset: 0;
}
.fut {
  stroke: var(--ap-line);
  stroke-dasharray: 3 4;
  vector-effect: non-scaling-stroke;
}
.now {
  fill: var(--ap-accent);
  animation: ap-now 1.6s ease-in-out infinite;
  transform-origin: 180px 40px;
}
@keyframes ap-now {
  50% {
    transform: scale(1.6);
    opacity: 0.6;
  }
}
.days {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  margin-top: 2px;
  font-size: 9px;
}
.days .f {
  opacity: 0.45;
}
.ppl {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-top: 14px;
}
.p {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.p svg {
  width: 56px;
  height: 56px;
  transform: rotate(-90deg);
}
.bg {
  fill: none;
  stroke: var(--ap-line);
  stroke-width: 5;
}
.seg {
  fill: none;
  stroke-width: 5;
  stroke-linecap: round;
}
.p > i {
  position: absolute;
  top: 14px;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  font-style: normal;
  font-size: 9px;
  font-weight: 700;
  color: #fff;
}
.p b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 14px;
}
</style>
