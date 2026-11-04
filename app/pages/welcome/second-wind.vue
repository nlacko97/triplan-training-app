<script setup lang="ts">
/**
 * Landing design 3, "Second Wind" (triathlon). Deep night, bioluminescent
 * data. A particle field breathes with your recovery: calm teal when rested,
 * turbulent coral when strained. The week is a dial; when life happens the
 * sessions orbit to new days. The season is a constellation of session glyphs.
 */
import { DEMO_DAYS, DEMO_EVENTS, demoSession, placeWeek, polyline, weekChanges, type DemoEvent } from '~/utils/landing-demo'

definePageMeta({ layout: false })
useHead({
  title: 'Second Wind · Train on the days your body says yes',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&display=swap' },
  ],
})

/* breathing field */
const canvas = ref<HTMLCanvasElement | null>(null)
const strained = ref(false)
let raf = 0
let flip: ReturnType<typeof setInterval> | undefined

function startField(reduce: boolean) {
  const c = canvas.value
  if (!c) return
  const ctx = c.getContext('2d')!
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const resize = () => {
    c.width = c.clientWidth * dpr
    c.height = c.clientHeight * dpr
  }
  resize()
  window.addEventListener('resize', resize)
  const N = Math.round(Math.min(900, (c.clientWidth * c.clientHeight) / 1400))
  const pts = Array.from({ length: N }, () => ({ x: Math.random() * c.width, y: Math.random() * c.height, life: Math.random() * 200 }))
  let mix = 0
  const t0 = performance.now()
  const frame = () => {
    const t = (performance.now() - t0) / 1000
    mix += ((strained.value ? 1 : 0) - mix) * 0.02
    const breath = 0.55 + 0.45 * Math.sin(t * (1.1 + mix * 1.4))
    ctx.fillStyle = `rgba(4, 8, 14, ${0.08 + mix * 0.04})`
    ctx.fillRect(0, 0, c.width, c.height)
    const r = Math.round(60 + mix * 195)
    const g = Math.round(220 - mix * 120)
    const b = Math.round(200 - mix * 110)
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${0.35 + breath * 0.45})`
    for (const p of pts) {
      const nx = p.x / c.width
      const ny = p.y / c.height
      const a = Math.sin(ny * 6 + t * 0.4) * (0.6 + mix * 2.2) + Math.cos(nx * 5 - t * 0.3) * (0.3 + mix * 1.6)
      const speed = (0.6 + breath * 0.9 + mix * 2.2) * dpr
      p.x += Math.cos(a) * speed + 0.5 * dpr
      p.y += Math.sin(a) * speed
      p.life -= 1
      if (p.x > c.width || p.x < 0 || p.y < 0 || p.y > c.height || p.life < 0) {
        p.x = Math.random() * c.width * 0.2
        p.y = Math.random() * c.height
        p.life = 120 + Math.random() * 200
      }
      ctx.fillRect(p.x, p.y, 1.4 * dpr, 1.4 * dpr)
    }
    if (!reduce) raf = requestAnimationFrame(frame)
  }
  if (reduce) for (let i = 0; i < 120; i++) frame()
  else frame()
}

/* week dial */
const event = ref<DemoEvent['key']>('planned')
const sessions = computed(() => placeWeek('tri', event.value))
const changes = computed(() => weekChanges('tri', event.value))
const blocked = computed(() => DEMO_EVENTS.find((e) => e.key === event.value)!.blocked)
const sportColor: Record<string, string> = { swim: '80 190 255', bike: '120 240 170', run: '255 120 110', strength: '200 190 255' }
function orbit(d: number, s: number) {
  const angle = -90 + d * (360 / 7) + 360 / 14 + (s ? 9 : -9)
  const radius = 150 + s * 62
  return { transform: `rotate(${angle}deg) translateX(${radius}px) rotate(${-angle}deg)` }
}
const sector = (d: number) => {
  const a0 = ((-90 + d * (360 / 7)) * Math.PI) / 180
  const a1 = ((-90 + (d + 1) * (360 / 7)) * Math.PI) / 180
  const R = 250
  const r = 110
  const f = (v: number) => v.toFixed(2)
  return `M${f(Math.cos(a0) * r)},${f(Math.sin(a0) * r)} L${f(Math.cos(a0) * R)},${f(Math.sin(a0) * R)} A${R},${R} 0 0 1 ${f(Math.cos(a1) * R)},${f(Math.sin(a1) * R)} L${f(Math.cos(a1) * r)},${f(Math.sin(a1) * r)} A${r},${r} 0 0 0 ${f(Math.cos(a0) * r)},${f(Math.sin(a0) * r)} Z`
}
const labelPos = (d: number) => {
  const a = ((-90 + d * (360 / 7) + 360 / 14) * Math.PI) / 180
  // Rounded: Node and browsers can disagree in the last float digits (hydration).
  return { x: Math.round(Math.cos(a) * 2750) / 10, y: Math.round(Math.sin(a) * 2750) / 10 }
}

/* constellation: 12 weeks of sessions as glyphs */
const glyphs = (() => {
  let x = 9
  const r = () => ((x = (x * 16807) % 2147483647) % 1000) / 1000
  const sports = ['swim', 'bike', 'run'] as const
  return Array.from({ length: 84 }, (_, i) => {
    const rest = i % 7 === 4 || r() < 0.08
    const sport = sports[Math.floor(r() * 3)]!
    return { i, rest, sport, dur: 0.25 + r() * 0.7, hard: r() < 0.22 }
  })
})()
const focus = ref(61)

/* analysis */
const session = demoSession()
const hrPts = polyline(session.map((s) => s.hr), 800, 160, 90, 190)
const pwPts = polyline(session.map((s) => s.power), 800, 160, 0, 300)

onMounted(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  startField(reduce)
  flip = setInterval(() => (strained.value = !strained.value), 5000)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  clearInterval(flip)
})
</script>

<template>
  <div class="sw">
    <header class="sw-bar">
      <NuxtLink to="/welcome" class="sw-logo">Second <i>Wind</i></NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="sw-btn sw-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="sw-hero">
      <canvas ref="canvas" class="sw-field" aria-hidden="true" />
      <div class="sw-hero-copy">
        <button class="sw-state" :class="{ hot: strained }" @click="strained = !strained">
          <i />{{ strained ? 'Strained · HRV −14%' : 'Rested · HRV +6%' }}
        </button>
        <h1>Train on the days<br />your body says <em>yes.</em></h1>
        <p>A triathlon coach that listens to your heart, your sleep and every session, then shapes swim, bike and run around what it hears.</p>
        <NuxtLink to="/register" class="sw-btn">Request access</NuxtLink>
      </div>
    </section>

    <!-- week dial -->
    <section class="sw-sec sw-week">
      <div class="sw-copy">
        <p class="sw-k">The week</p>
        <h2>Life moves.<br /><em>Your sessions orbit.</em></h2>
        <div class="sw-evs">
          <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
        </div>
        <TransitionGroup name="sw-ln" tag="ul" class="sw-changes">
          <li v-for="(c, i) in changes" :key="event + i" :style="{ transitionDelay: i * 0.1 + 's' }">{{ c }}</li>
        </TransitionGroup>
      </div>
      <div class="sw-dial-wrap">
        <svg viewBox="-300 -300 600 600" class="sw-dial">
          <path v-for="(d, i) in DEMO_DAYS" :key="d" :d="sector(i)" class="sw-sector" :class="{ blocked: blocked.includes(i) }" />
          <text v-for="(d, i) in DEMO_DAYS" :key="'l' + d" :x="labelPos(i).x" :y="labelPos(i).y" class="sw-day" text-anchor="middle" dominant-baseline="middle">{{ d }}</text>
          <g v-for="s in sessions" :key="s.id" class="sw-sess" :class="{ dropped: s.dropped, changed: s.changed && !s.dropped }" :style="orbit(s.d, s.s)">
            <circle :r="7 + s.min / 22" :style="{ fill: `rgb(${sportColor[s.sport]})`, filter: `drop-shadow(0 0 10px rgb(${sportColor[s.sport]}))` }" />
            <circle v-if="s.intensity === 'hard'" :r="12 + s.min / 22" class="sw-ring" />
          </g>
          <text x="0" y="-6" text-anchor="middle" class="sw-center">{{ DEMO_EVENTS.find((e) => e.key === event)!.label }}</text>
          <text x="0" y="18" text-anchor="middle" class="sw-center-sub">{{ sessions.filter((s) => !s.dropped).length }} sessions</text>
        </svg>
        <div class="sw-key"><span v-for="(c, k) in sportColor" :key="k" :style="{ '--c': c }">{{ k }}</span><span class="ring">hard</span></div>
      </div>
    </section>

    <!-- constellation + analysis -->
    <section class="sw-sec sw-stars">
      <div class="sw-copy">
        <p class="sw-k">Every session</p>
        <h2>Your season,<br /><em>read like a sky.</em></h2>
        <p class="sw-body">Twelve weeks, one glyph per session. Tap any of them and the coach tells you what happened inside it: the reps, the drift, the fade.</p>
      </div>
      <div class="sw-sky">
        <button
          v-for="g in glyphs"
          :key="g.i"
          class="sw-g"
          :class="{ rest: g.rest, on: focus === g.i }"
          :style="{ '--c': sportColor[g.sport], '--a': g.dur, animationDelay: (g.i % 13) * 0.2 + 's' }"
          :aria-label="g.rest ? 'Rest day' : `${g.sport} session`"
          @click="!g.rest && (focus = g.i)"
        >
          <svg v-if="!g.rest" viewBox="0 0 40 40"><circle cx="20" cy="20" r="14" pathLength="1" /><circle v-if="g.hard" cx="20" cy="20" r="4" class="core" /></svg>
        </button>
      </div>
      <div class="sw-analysis">
        <div class="sw-analysis-head"><b>Threshold 3 × 12′</b><span>Decoupling 3.1% · reliable</span></div>
        <svg viewBox="0 0 800 170" preserveAspectRatio="none">
          <defs>
            <linearGradient id="swfade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="rgb(255 120 110)" stop-opacity="0.35" /><stop offset="1" stop-color="rgb(255 120 110)" stop-opacity="0" /></linearGradient>
          </defs>
          <polyline :points="pwPts" class="sw-pw" />
          <polygon :points="`0,170 ${hrPts} 800,170`" fill="url(#swfade)" />
          <polyline :points="hrPts" class="sw-hr" />
        </svg>
        <p>“Power held at 235 W on all three. Heart rate drifted 4 beats on the last rep: aerobic base is there, the short night shows.”</p>
      </div>
    </section>

    <section class="sw-end">
      <h2>Catch your<br /><em>second wind.</em></h2>
      <NuxtLink to="/register" class="sw-btn">Request access</NuxtLink>
    </section>

    <footer class="sw-foot">
      <span>© {{ new Date().getFullYear() }} Second Wind</span>
      <nav>
        <NuxtLink to="/privacy">Privacy</NuxtLink>
        <NuxtLink to="/terms">Terms</NuxtLink>
        <NuxtLink to="/legal">Company</NuxtLink>
      </nav>
    </footer>
  </div>
</template>

<style scoped>
.sw {
  --bg: 4 8 14;
  --ink: 226 236 240;
  --dim: 128 148 160;
  --glow: 90 230 205;
  --hot: 255 120 110;
  background: rgb(var(--bg));
  color: rgb(var(--ink));
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  overflow-x: clip;
  min-height: 100dvh;
}
.sw :where(h1, h2, .sw-logo, .sw-analysis p, .sw-center) {
  font-family: 'Instrument Serif', Georgia, serif;
  font-weight: 400;
}
.sw :where(h1, h2) em,
.sw-logo i {
  font-style: italic;
  color: rgb(var(--glow));
}
.sw-bar {
  position: absolute;
  inset: 0 0 auto;
  z-index: 5;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px clamp(16px, 4vw, 52px);
  font-size: 13px;
}
.sw-logo {
  font-size: 26px;
}
.sw-bar nav {
  display: flex;
  gap: 16px;
  align-items: center;
}
.sw-btn {
  display: inline-block;
  padding: 15px 24px;
  border-radius: 999px;
  border: 1px solid rgb(var(--glow) / 0.6);
  color: rgb(var(--glow));
  font-size: 13px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  box-shadow: 0 0 30px -6px rgb(var(--glow) / 0.5);
  transition:
    background 0.3s,
    color 0.3s;
}
.sw-btn:hover {
  background: rgb(var(--glow));
  color: rgb(var(--bg));
}
.sw-btn--sm {
  padding: 9px 14px;
  font-size: 11px;
}

.sw-hero {
  position: relative;
  min-height: 100dvh;
  display: flex;
  align-items: flex-end;
  padding: 0 clamp(16px, 4vw, 52px) clamp(48px, 9vw, 110px);
}
.sw-field {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.sw-hero-copy {
  position: relative;
  max-width: 900px;
}
.sw-state {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-radius: 99px;
  font-size: 12px;
  background: rgb(var(--glow) / 0.1);
  color: rgb(var(--glow));
  transition: all 0.6s;
}
.sw-state i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
  box-shadow: 0 0 12px currentColor;
  animation: sw-pulse 1.4s infinite;
}
.sw-state.hot {
  background: rgb(var(--hot) / 0.12);
  color: rgb(var(--hot));
}
.sw h1 {
  font-size: clamp(3.4rem, 9.4vw, 9rem);
  line-height: 0.9;
  margin: 22px 0;
  text-shadow: 0 0 40px rgb(var(--bg));
  animation: sw-in 1.4s both;
}
.sw-hero-copy > p {
  max-width: 44ch;
  font-size: 14px;
  line-height: 1.75;
  color: rgb(var(--ink) / 0.8);
  margin-bottom: 28px;
  animation: sw-in 1.4s 0.2s both;
}

.sw-sec {
  display: grid;
  gap: 40px;
  align-items: center;
  padding: clamp(70px, 11vw, 140px) clamp(16px, 4vw, 52px);
}
@media (min-width: 1000px) {
  .sw-week {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
  }
  .sw-stars {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
  }
  .sw-analysis {
    grid-column: 1 / -1;
  }
}
.sw-k {
  font-size: 11px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: rgb(var(--dim));
}
.sw h2 {
  font-size: clamp(2.8rem, 6vw, 5.6rem);
  line-height: 0.95;
  margin: 14px 0 26px;
}
.sw-body {
  max-width: 42ch;
  line-height: 1.75;
  font-size: 14px;
  color: rgb(var(--ink) / 0.75);
}
.sw-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.sw-evs button {
  padding: 9px 14px;
  border-radius: 99px;
  border: 1px solid rgb(var(--ink) / 0.2);
  font-size: 12px;
  transition: all 0.3s;
}
.sw-evs button.on {
  border-color: rgb(var(--glow));
  color: rgb(var(--glow));
  box-shadow: 0 0 20px -4px rgb(var(--glow) / 0.6);
}
.sw-changes {
  display: grid;
  gap: 10px;
  margin-top: 26px;
  min-height: 120px;
}
.sw-changes li {
  font-size: 14px;
  line-height: 1.6;
  padding-left: 18px;
  position: relative;
}
.sw-changes li::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0.6em;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: rgb(var(--glow));
  box-shadow: 0 0 8px rgb(var(--glow));
}
.sw-ln-enter-active {
  transition: all 0.5s;
}
.sw-ln-enter-from {
  opacity: 0;
  transform: translateY(8px);
}
.sw-ln-leave-active {
  display: none;
}
.sw-dial-wrap {
  justify-self: center;
  width: min(100%, 560px);
}
.sw-dial {
  width: 100%;
  height: auto;
  overflow: visible;
}
.sw-sector {
  fill: rgb(var(--ink) / 0.03);
  stroke: rgb(var(--ink) / 0.12);
  transition: fill 0.6s;
}
.sw-sector.blocked {
  fill: rgb(var(--hot) / 0.14);
}
.sw-day {
  fill: rgb(var(--dim));
  font-size: 15px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}
.sw-sess {
  transition:
    transform 1.1s cubic-bezier(0.65, 0, 0.25, 1),
    opacity 0.6s;
}
.sw-sess.dropped {
  opacity: 0;
}
.sw-ring {
  fill: none;
  stroke: rgb(var(--ink) / 0.7);
  stroke-width: 1.4;
  stroke-dasharray: 3 4;
}
.sw-sess.changed circle:first-child {
  animation: sw-pulse 1.6s infinite;
}
.sw-center {
  fill: rgb(var(--ink));
  font-size: 30px;
}
.sw-center-sub {
  fill: rgb(var(--dim));
  font-size: 13px;
}
.sw-key {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 14px;
  margin-top: 12px;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: rgb(var(--dim));
}
.sw-key span::before {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 6px;
  border-radius: 50%;
  background: rgb(var(--c));
  box-shadow: 0 0 8px rgb(var(--c));
}
.sw-key .ring::before {
  background: none;
  border: 1px dashed rgb(var(--ink));
  box-shadow: none;
}

.sw-sky {
  display: grid;
  grid-template-columns: repeat(14, minmax(0, 1fr));
  gap: 4px;
}
.sw-g {
  aspect-ratio: 1;
  border-radius: 50%;
  transition: transform 0.3s;
  animation: sw-twinkle 3s ease-in-out infinite alternate;
}
.sw-g svg {
  width: 100%;
  height: 100%;
}
.sw-g circle {
  fill: none;
  stroke: rgb(var(--c));
  stroke-width: 3;
  stroke-linecap: round;
  stroke-dasharray: var(--a) 1;
  transform: rotate(-90deg);
  transform-origin: center;
  filter: drop-shadow(0 0 4px rgb(var(--c)));
}
.sw-g .core {
  fill: rgb(var(--c));
  stroke: none;
}
.sw-g.rest {
  animation: none;
  background: radial-gradient(circle, rgb(var(--ink) / 0.25) 1px, transparent 2px);
}
.sw-g:not(.rest):hover,
.sw-g.on {
  transform: scale(1.5);
  z-index: 1;
}
.sw-g.on {
  background: rgb(var(--ink) / 0.08);
}
.sw-analysis {
  padding: 26px;
  border-radius: 24px;
  background: linear-gradient(180deg, rgb(var(--ink) / 0.05), transparent);
  border: 1px solid rgb(var(--ink) / 0.08);
}
.sw-analysis-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}
.sw-analysis-head span {
  color: rgb(var(--glow));
}
.sw-analysis svg {
  width: 100%;
  height: 170px;
  margin: 18px 0;
}
.sw-pw,
.sw-hr {
  fill: none;
  stroke-width: 1.6;
  vector-effect: non-scaling-stroke;
}
.sw-pw {
  stroke: rgb(var(--glow) / 0.6);
}
.sw-hr {
  stroke: rgb(var(--hot));
  filter: drop-shadow(0 0 6px rgb(var(--hot)));
}
.sw-analysis p {
  font-size: clamp(1.3rem, 2.4vw, 1.9rem);
  line-height: 1.3;
  max-width: 50ch;
}
.sw-end {
  padding: clamp(100px, 16vw, 200px) clamp(16px, 4vw, 52px);
  text-align: center;
  background: radial-gradient(ellipse at 50% 100%, rgb(var(--glow) / 0.16), transparent 60%);
}
.sw-end h2 {
  font-size: clamp(3.4rem, 10vw, 9rem);
  margin-bottom: 34px;
}
.sw-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 22px clamp(16px, 4vw, 52px);
  font-size: 12px;
  color: rgb(var(--dim));
  border-top: 1px solid rgb(var(--ink) / 0.08);
}
.sw-foot nav {
  display: flex;
  gap: 18px;
}
@keyframes sw-in {
  from {
    opacity: 0;
    filter: blur(14px);
    transform: translateY(20px);
  }
}
@keyframes sw-pulse {
  50% {
    opacity: 0.45;
  }
}
@keyframes sw-twinkle {
  to {
    opacity: 0.55;
  }
}
@media (prefers-reduced-motion: reduce) {
  .sw *,
  .sw *::before {
    animation: none !important;
    transition: none !important;
  }
}
</style>
