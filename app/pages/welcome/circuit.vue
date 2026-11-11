<script setup lang="ts">
/**
 * Landing design "Circuit" (PCB, generalist). The app as a system: live app
 * screens are the nodes on a circuit board, and data packets travel the
 * copper traces between them, watch → sync → readiness and analysis →
 * coach (with its notebook and the plan rules) → today, the week, the race,
 * friends → and back to the watch. Hover a node to light its connections and
 * read what it does. The board scales to fit; on phones it becomes a
 * vertical flow.
 */
import { APP_DARK } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Circuit · How TriPlan thinks',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Martian+Mono:wght@400;600;800&display=swap' },
  ],
})

type Node = { id: string; t: string; d: string; x: number; y: number; w: number; kind: 'in' | 'brain' | 'out' }
const NODES: Node[] = [
  { id: 'watch', t: 'Your watch', d: 'Records everything, runs what TriPlan sends it.', x: 40, y: 30, w: 250, kind: 'in' },
  { id: 'sync', t: 'Sync', d: 'Garmin direct or intervals.icu. A Garmin export zip backfills years.', x: 330, y: 60, w: 210, kind: 'in' },
  { id: 'ready', t: 'Readiness', d: 'HRV vs your 60-day normal, sleep, resting HR, Body Battery.', x: 640, y: 20, w: 260, kind: 'brain' },
  { id: 'session', t: 'Session analysis', d: 'Reps found, checked against the plan, drift and zones.', x: 610, y: 310, w: 420, kind: 'brain' },
  { id: 'coach', t: 'Coach', d: 'Reads everything through tools. Proposes; you apply.', x: 1100, y: 20, w: 370, kind: 'brain' },
  { id: 'notes', t: 'Notebook', d: 'What it knows about you. You can read and edit it.', x: 1100, y: 500, w: 370, kind: 'brain' },
  { id: 'today', t: 'Today', d: 'Shaped by last night. Sent to your watch.', x: 40, y: 400, w: 500, kind: 'out' },
  { id: 'week', t: 'Next week', d: 'Drafted every Sunday, redrafted when life happens.', x: 610, y: 750, w: 420, kind: 'out' },
  { id: 'race', t: 'Season & race', d: 'Fitness to race day, the race paced and fuelled.', x: 40, y: 830, w: 500, kind: 'out' },
  { id: 'friends', t: 'Friends', d: 'Your sessions, never your body data.', x: 1100, y: 820, w: 370, kind: 'out' },
]
const EDGES: [string, string, 'data' | 'plan'][] = [
  ['watch', 'sync', 'data'],
  ['sync', 'ready', 'data'],
  ['sync', 'session', 'data'],
  ['ready', 'coach', 'data'],
  ['session', 'coach', 'data'],
  ['notes', 'coach', 'data'],
  ['session', 'notes', 'data'],
  ['coach', 'today', 'plan'],
  ['coach', 'week', 'plan'],
  ['today', 'watch', 'plan'],
  ['session', 'race', 'data'],
  ['session', 'friends', 'data'],
  ['week', 'today', 'plan'],
]
const CW = 1500
const CH = 1300

const board = ref<HTMLElement | null>(null)
const wrap = ref<HTMLElement | null>(null)
const scale = ref(1)
const boxes = ref<Record<string, { x: number; y: number; w: number; h: number }>>({})
const wide = ref(true)
const hover = ref<string | null>(null)

function measure() {
  const w = wrap.value
  const b = board.value
  if (!w || !b) return
  wide.value = w.clientWidth >= 900
  scale.value = Math.min(1, w.clientWidth / CW)
  if (!wide.value) return
  const out: typeof boxes.value = {}
  b.querySelectorAll<HTMLElement>('[data-node]').forEach((el) => {
    out[el.dataset.node!] = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }
  })
  boxes.value = out
}
function anchor(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }
  const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  const dx = bc.x - ac.x
  const dy = bc.y - ac.y
  if (Math.abs(dx) > Math.abs(dy) * 0.8) {
    const s = { x: dx > 0 ? a.x + a.w : a.x, y: ac.y }
    const e = { x: dx > 0 ? b.x : b.x + b.w, y: bc.y }
    const m = (e.x - s.x) / 2
    return `M${s.x},${s.y} C${s.x + m},${s.y} ${e.x - m},${e.y} ${e.x},${e.y}`
  }
  const s = { x: ac.x, y: dy > 0 ? a.y + a.h : a.y }
  const e = { x: bc.x, y: dy > 0 ? b.y : b.y + b.h }
  const m = (e.y - s.y) / 2
  return `M${s.x},${s.y} C${s.x},${s.y + m} ${e.x},${e.y - m} ${e.x},${e.y}`
}
const wires = computed(() =>
  EDGES.map(([a, b, k], i) => {
    const A = boxes.value[a]
    const B = boxes.value[b]
    return A && B ? { id: `${a}-${b}`, a, b, k, d: anchor(A, B), dur: 2.4 + (i % 4) * 0.6 } : null
  }).filter((x): x is NonNullable<typeof x> => !!x),
)
const lit = (w: { a: string; b: string }) => !hover.value || w.a === hover.value || w.b === hover.value
const hovered = computed(() => NODES.find((n) => n.id === hover.value) ?? null)

let ro: ResizeObserver | undefined
onMounted(() => {
  ro = new ResizeObserver(() => measure())
  if (wrap.value) ro.observe(wrap.value)
  if (board.value) ro.observe(board.value)
  measure()
  setTimeout(measure, 600)
})
onBeforeUnmount(() => ro?.disconnect())
</script>

<template>
  <div class="ci" :style="APP_DARK">
    <header class="ci-bar">
      <NuxtLink to="/welcome" class="ci-logo"><i />Circuit</NuxtLink>
      <nav>
        <NuxtLink to="/welcome/features">Features</NuxtLink>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="ci-btn ci-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="ci-hero">
      <p class="ci-k">How it works</p>
      <h1>Not a plan.<br /><span>A system.</span></h1>
      <p class="ci-lede">A plan is a PDF. TriPlan is wired together: what your watch records changes what the coach knows, what the coach knows changes your week, and your week goes back to your watch. Hover any part of the board.</p>
      <div class="ci-legend"><span class="d"><i />Your data</span><span class="p"><i />Plan changes, after your OK</span></div>
    </section>

    <section ref="wrap" class="ci-wrap" :style="wide ? { height: `${CH * scale}px` } : {}">
      <div ref="board" class="ci-board" :class="{ wide, dim: !!hover }" :style="wide ? { width: `${CW}px`, height: `${CH}px`, transform: `scale(${scale})` } : {}">
        <svg v-if="wide" class="ci-wires" :viewBox="`0 0 ${CW} ${CH}`" aria-hidden="true">
          <defs>
            <pattern id="ci-grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#1b3a2e" /></pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#ci-grid)" />
          <g v-for="w in wires" :key="w.id" :class="['wire', w.k, { lit: lit(w) }]">
            <path :id="`ci-${w.id}`" :d="w.d" class="trace" />
            <circle r="4.5" class="pk">
              <animateMotion :dur="`${w.dur}s`" repeatCount="indefinite" :path="w.d" />
            </circle>
            <circle r="4.5" class="pk">
              <animateMotion :dur="`${w.dur}s`" :begin="`${w.dur / 2}s`" repeatCount="indefinite" :path="w.d" />
            </circle>
          </g>
        </svg>

        <article
          v-for="n in NODES"
          :key="n.id"
          :data-node="n.id"
          class="ci-node"
          :class="[n.kind, { on: hover === n.id }]"
          :style="wide ? { left: `${n.x}px`, top: `${n.y}px`, width: `${n.w}px` } : {}"
          tabindex="0"
          @mouseenter="hover = n.id"
          @mouseleave="hover = null"
          @focus="hover = n.id"
          @blur="hover = null"
        >
          <header><i />{{ n.t }}</header>
          <div class="ci-c" :class="n.id">
            <LandingAppWatch v-if="n.id === 'watch'" :size="190" :speed="40" />
            <div v-else-if="n.id === 'sync'" class="ci-sync">
              <span><b>Garmin</b>activities · sleep · HRV</span>
              <span><b>intervals.icu</b>history · zones · fitness</span>
              <span><b>Export zip</b>years of history</span>
            </div>
            <LandingAppRing v-else-if="n.id === 'ready'" strained :size="150" />
            <LandingAppPlanActual v-else-if="n.id === 'session'" />
            <LandingAppProposal v-else-if="n.id === 'coach'" autoplay />
            <LandingAppNotebook v-else-if="n.id === 'notes'" :count="1" />
            <LandingAppToday v-else-if="n.id === 'today'" strained :vitals="false" />
            <LandingAppSunday v-else-if="n.id === 'week'" :play="false" />
            <LandingAppRace v-else-if="n.id === 'race'" />
            <LandingAppPulse v-else-if="n.id === 'friends'" />
          </div>
          <p class="ci-d">{{ n.d }}</p>
        </article>
      </div>
      <Transition name="ci-tip">
        <div v-if="wide && hovered" class="ci-tip"><b>{{ hovered.t }}</b>{{ hovered.d }}</div>
      </Transition>
    </section>

    <section class="ci-cols">
      <LandingReveal
v-for="(c, i) in [
        ['Inputs', 'Your watch, synced from Garmin or intervals.icu. Years of history from a Garmin export, on day one.'],
        ['Brains', 'Readiness against your own normal, every session analysed, a coach with a notebook and a good coach’s rules.'],
        ['Outputs', 'Today’s session on your wrist, next week drafted, the race paced, your friends kept in the loop.'],
      ]" :key="c[0]" class="ci-col" :style="{ transitionDelay: `${i * 0.1}s` }">
        <span>{{ String(i + 1).padStart(2, '0') }}</span>
        <b>{{ c[0] }}</b>
        <p>{{ c[1] }}</p>
      </LandingReveal>
    </section>

    <section class="ci-end">
      <h2>Plug yourself <span>in.</span></h2>
      <NuxtLink to="/register" class="ci-btn">Request access</NuxtLink>
      <small>Free in beta · run, ride, tri</small>
    </section>

    <footer class="ci-foot">
      <span>Circuit · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.ci {
  --disp: 'Martian Mono', 'JetBrains Mono', monospace;
  --cu: #d4914f;
  --mint: #66f0b4;
  --pcb: #07120e;
  min-height: 100vh;
  background: var(--pcb);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.ci-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px clamp(16px, 3vw, 40px);
}
.ci-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--disp);
  font-weight: 800;
  font-size: 18px;
  text-transform: uppercase;
}
.ci-logo i {
  width: 16px;
  height: 16px;
  border-radius: 3px;
  border: 2px solid var(--cu);
  box-shadow:
    -6px 0 0 -4px var(--cu),
    6px 0 0 -4px var(--cu);
}
.ci-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.ci-btn {
  display: inline-flex;
  padding: 13px 22px;
  border-radius: 6px;
  background: var(--mint);
  color: #03170e;
  font-family: var(--disp);
  font-weight: 800;
  font-size: 13px;
  text-transform: uppercase;
  box-shadow: 0 0 30px -8px var(--mint);
}
.ci-btn--sm {
  padding: 8px 12px;
  font-size: 11px;
}
.ci-k {
  font-family: var(--disp);
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--cu);
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 800;
  letter-spacing: -0.04em;
  line-height: 0.98;
  text-transform: uppercase;
}
h1 span,
h2 span {
  color: var(--mint);
  text-shadow: 0 0 30px rgba(102, 240, 180, 0.35);
}
.ci-hero {
  max-width: 1200px;
  margin: 0 auto;
  padding: 50px clamp(16px, 3vw, 40px) 40px;
}
h1 {
  margin: 16px 0 22px;
  font-size: clamp(42px, 6.6vw, 100px);
}
.ci-lede {
  max-width: 640px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.ci-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
  margin-top: 22px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  color: var(--ap-mute);
}
.ci-legend span {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.ci-legend i {
  width: 22px;
  height: 3px;
  border-radius: 2px;
  background: var(--mint);
  box-shadow: 0 0 8px var(--mint);
}
.ci-legend .p i {
  background: var(--cu);
  box-shadow: 0 0 8px var(--cu);
}

/* ── board ── */
.ci-wrap {
  position: relative;
  max-width: 1500px;
  margin: 0 auto;
  padding: 0 clamp(16px, 2vw, 30px);
}
.ci-board {
  position: relative;
}
.ci-board.wide {
  transform-origin: top left;
}
.ci-wires {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.trace {
  fill: none;
  stroke: #2a4a3b;
  stroke-width: 3;
  transition:
    stroke 0.3s,
    opacity 0.3s;
}
.wire.lit .trace {
  stroke: color-mix(in srgb, var(--mint) 55%, #2a4a3b);
}
.wire.plan.lit .trace {
  stroke: color-mix(in srgb, var(--cu) 70%, #2a4a3b);
}
.pk {
  fill: var(--mint);
  filter: drop-shadow(0 0 4px var(--mint));
}
.wire.plan .pk {
  fill: var(--cu);
  filter: drop-shadow(0 0 4px var(--cu));
}
.dim .wire:not(.lit) {
  opacity: 0.15;
}
.ci-node {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: 16px;
  background: #0c1a14;
  border: 1px solid #1f3a2e;
  box-shadow: 0 20px 40px -20px rgba(0, 0, 0, 0.8);
  outline: none;
  transition:
    border-color 0.3s,
    box-shadow 0.3s,
    opacity 0.3s;
}
.ci-board.wide .ci-node {
  position: absolute;
}
.dim .ci-node:not(.on) {
  opacity: 0.55;
}
.ci-node.on {
  border-color: var(--mint);
  box-shadow:
    0 0 0 1px var(--mint),
    0 0 40px -10px var(--mint);
}
.ci-node header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: var(--disp);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-ink2);
}
.ci-node header i {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 2px solid var(--cu);
  background: var(--pcb);
}
.ci-node.brain header i {
  border-color: var(--mint);
}
.ci-c {
  display: flex;
  justify-content: center;
}
.ci-c > * {
  flex: 1;
  min-width: 0;
}
.ci-c.watch > *,
.ci-c.ready > * {
  flex: none;
}
.ci-sync {
  display: grid;
  gap: 6px;
}
.ci-sync span {
  padding: 8px 10px;
  border-radius: 8px;
  background: #102419;
  border: 1px solid #1f3a2e;
  font-size: 11px;
  color: var(--ap-mute);
}
.ci-sync b {
  display: block;
  font-size: 13px;
  color: var(--ap-ink);
}
.ci-d {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--ap-mute);
}
.ci-tip {
  position: fixed;
  left: 50%;
  bottom: 24px;
  z-index: 10;
  display: flex;
  gap: 10px;
  max-width: min(640px, calc(100vw - 32px));
  padding: 12px 18px;
  border-radius: 12px;
  background: #0c1a14;
  border: 1px solid var(--mint);
  box-shadow: 0 0 40px -10px var(--mint);
  transform: translateX(-50%);
  font-size: 14px;
  color: var(--ap-ink2);
}
.ci-tip b {
  font-family: var(--disp);
  font-size: 12px;
  text-transform: uppercase;
  color: var(--mint);
  white-space: nowrap;
}
.ci-tip-enter-active,
.ci-tip-leave-active {
  transition:
    opacity 0.2s,
    transform 0.2s;
}
.ci-tip-enter-from,
.ci-tip-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}

.ci-cols {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  max-width: 1200px;
  margin: 90px auto 0;
  padding: 0 clamp(16px, 3vw, 40px);
}
.ci-col {
  padding: 24px;
  border-radius: 14px;
  border: 1px solid #1f3a2e;
  background: #0a1611;
}
.ci-col span {
  font-family: var(--disp);
  font-size: 12px;
  color: var(--cu);
}
.ci-col b {
  display: block;
  margin: 8px 0;
  font-family: var(--disp);
  font-size: 22px;
  text-transform: uppercase;
}
.ci-col p {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.ci-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 22px;
  padding: 160px 16px 140px;
  text-align: center;
}
.ci-end h2 {
  font-size: clamp(44px, 7vw, 100px);
}
.ci-end small {
  font-size: 13px;
  color: var(--ap-mute);
}
.ci-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 3vw, 40px);
  border-top: 1px solid #1a3027;
  font-size: 12px;
  color: var(--ap-mute);
}
.ci-foot nav {
  display: flex;
  gap: 18px;
}
/* phones: a vertical flow with one trace down the side */
.ci-board:not(.wide) {
  display: flex;
  flex-direction: column;
  gap: 26px;
  padding-left: 22px;
  border-left: 3px solid #2a4a3b;
}
.ci-board:not(.wide) .ci-node {
  position: relative;
}
.ci-board:not(.wide) .ci-node::before {
  content: '';
  position: absolute;
  left: -30px;
  top: 18px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--mint);
  box-shadow: 0 0 10px var(--mint);
}
@media (max-width: 760px) {
  .ci-bar nav a:not(.ci-btn) {
    display: none;
  }
  .ci-cols {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
