<script setup lang="ts">
/**
 * Landing concept C, "Kinetic": a moving poster. SWIM / BIKE / RUN in the
 * brand's variable-width display face, each word breathing at its sport's
 * cadence (stroke, pedal, stride). Contour lines drift and follow the pointer,
 * ticker rows speed up with scroll velocity, and a week board rearranges itself
 * when life happens. Fixed off-white poster palette; sport colours from tokens.
 */
definePageMeta({ layout: false })
useHead({
  title: 'TriPlan · One coach, three sports',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    {
      rel: 'stylesheet',
      href: 'https://fonts.googleapis.com/css2?family=Anybody:wdth,wght@50..150,300..900&display=swap',
    },
  ],
})

/* ── contour field ───────────────────────────────────────────── */
const contours = ref<string[]>([])
const pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 }

function contourPaths(t: number): string[] {
  const out: string[] = []
  for (let i = 0; i < 14; i++) {
    const base = 40 + i * 46
    let d = ''
    for (let x = -20; x <= 1220; x += 30) {
      const y =
        base +
        Math.sin(x / 170 + t * 0.35 + i * 0.5) * 26 +
        Math.cos(x / 90 - t * 0.22 + i) * 10 +
        Math.sin((x - pointer.x * 1200) / 260) * 40 * Math.exp(-(((i * 46 - pointer.y * 640) / 220) ** 2))
      d += `${x === -20 ? 'M' : 'L'}${x},${y.toFixed(1)} `
    }
    out.push(d)
  }
  return out
}

/* ── tickers driven by scroll velocity ───────────────────────── */
const tickA = ref(0)
const tickB = ref(0)
const rowA = 'CTL 83 · TSB +1 · HRV +8% vs baseline · NP 193 W · 100 m @ 1:53 · 4:35 /km · Decoupling 3.1% · '
const rowB = 'Swim sets · Week drafts · Garmin workouts · Race predictor · Coach notebook · Readiness · '

/* ── the week that rearranges itself ─────────────────────────── */
type Sess = { id: string; sport: 'swim' | 'bike' | 'run' | 'strength'; label: string }
type Scenario = { tag: string; note: string; blocked: number[]; place: Record<string, [number, number]> }
const sessions: Sess[] = [
  { id: 'a', sport: 'swim', label: 'CSS 10×200' },
  { id: 'b', sport: 'run', label: 'Threshold 3×1k' },
  { id: 'c', sport: 'bike', label: 'Sweet spot' },
  { id: 'd', sport: 'run', label: 'Long run' },
  { id: 'e', sport: 'swim', label: 'Aerobic 3k' },
  { id: 'f', sport: 'bike', label: 'Long ride' },
  { id: 'g', sport: 'strength', label: 'Gym' },
  { id: 'h', sport: 'run', label: 'Brick run' },
]
const scenarios: Scenario[] = [
  {
    tag: 'Planned',
    note: 'Your week, as drafted on Sunday.',
    blocked: [],
    place: { a: [0, 0], b: [1, 0], g: [1, 1], c: [2, 0], d: [3, 0], e: [4, 0], f: [5, 0], h: [5, 1] },
  },
  {
    tag: 'Away Tue–Thu',
    note: 'Work trip. Runs go with you, the bike waits.',
    blocked: [1, 2, 3],
    place: { a: [0, 0], g: [0, 1], b: [1, 0], d: [3, 0], c: [4, 0], e: [4, 1], f: [5, 0], h: [5, 1] },
  },
  {
    tag: 'Bad night, low HRV',
    note: 'Threshold moves back a day. Easy stays easy.',
    blocked: [1],
    place: { a: [0, 0], g: [0, 1], c: [2, 0], b: [2, 1], d: [3, 0], e: [4, 0], f: [6, 0], h: [6, 1] },
  },
]
const scene = ref(0)
const sc = computed(() => scenarios[scene.value]!)
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/* ── readiness ring ──────────────────────────────────────────── */
const ready = [
  { label: 'Execute as written', sub: 'HRV +8% vs your 60-day baseline', tone: 'positive' },
  { label: 'Keep it aerobic', sub: 'HRV −11%, resting HR +4', tone: 'warn' },
  { label: 'Swap for rest', sub: 'Three low nights in a row', tone: 'danger' },
] as const
const readyIdx = ref(0)

let raf = 0
let lastY = 0
let vel = 0
let timers: ReturnType<typeof setInterval>[] = []

function onPointer(e: PointerEvent) {
  pointer.tx = e.clientX / window.innerWidth
  pointer.ty = e.clientY / window.innerHeight
}

onMounted(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  contours.value = contourPaths(0)
  lastY = window.scrollY
  if (!reduce) {
    const t0 = performance.now()
    const loop = () => {
      const t = (performance.now() - t0) / 1000
      pointer.x += (pointer.tx - pointer.x) * 0.05
      pointer.y += (pointer.ty - pointer.y) * 0.05
      contours.value = contourPaths(t)
      const dy = window.scrollY - lastY
      lastY = window.scrollY
      vel = vel * 0.9 + Math.abs(dy) * 0.1
      const speed = 0.6 + vel * 0.5
      tickA.value = (tickA.value - speed) % 2000
      tickB.value = (tickB.value + speed * 0.8) % 2000
      raf = requestAnimationFrame(loop)
    }
    loop()
    window.addEventListener('pointermove', onPointer, { passive: true })
  }
  timers = [
    setInterval(() => (scene.value = (scene.value + 1) % scenarios.length), 3200),
    setInterval(() => (readyIdx.value = (readyIdx.value + 1) % ready.length), 2600),
  ]
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  timers.forEach(clearInterval)
  window.removeEventListener('pointermove', onPointer)
})
</script>

<template>
  <div class="kn">
    <header class="kn-bar">
      <NuxtLink to="/welcome" class="kn-brand"><span class="kn-mark">TP</span>TriPlan</NuxtLink>
      <nav>
        <span class="kn-pill">Invite-only beta</span>
        <NuxtLink to="/login" class="kn-in">Sign in</NuxtLink>
      </nav>
    </header>

    <!-- ───────────── hero poster ───────────── -->
    <section class="kn-hero">
      <svg class="kn-contours" viewBox="0 0 1200 640" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <path v-for="(d, i) in contours" :key="i" :d="d" :class="{ hi: i % 4 === 2 }" />
      </svg>

      <h1 class="kn-words" aria-label="Swim, bike, run">
        <span class="kn-w kn-w--swim"><b>Swim</b><small>≈ 26 strokes / min</small></span>
        <span class="kn-w kn-w--bike"><b>Bike</b><small>92 rpm</small></span>
        <span class="kn-w kn-w--run"><b>Run</b><small>180 spm</small></span>
      </h1>

      <div class="kn-hero-foot">
        <p>
          <strong>One coach for all three.</strong> It reads your Garmin, rewrites your week when life happens, and puts the session on your
          wrist.
        </p>
        <div class="kn-cta">
          <NuxtLink to="/register" class="kn-btn">Request an invite</NuxtLink>
          <a href="#week" class="kn-btn kn-btn--line">See it move ↓</a>
        </div>
      </div>
    </section>

    <!-- ───────────── tickers ───────────── -->
    <div class="kn-tick" aria-hidden="true">
      <div class="kn-row" :style="{ transform: `translateX(${tickA}px)` }">{{ rowA.repeat(6) }}</div>
      <div class="kn-row kn-row--out" :style="{ transform: `translateX(${tickB - 2000}px)` }">{{ rowB.repeat(8) }}</div>
    </div>

    <!-- ───────────── week board ───────────── -->
    <section id="week" class="kn-week">
      <div class="kn-sec-head">
        <p class="kn-label">Adaptive weeks</p>
        <h2>The week that <span>rearranges</span> itself.</h2>
      </div>
      <div class="kn-board-wrap">
        <div class="kn-scene">
          <Transition name="kn-swap" mode="out-in">
            <div :key="sc.tag" class="kn-scene-in">
              <b>{{ sc.tag }}</b>
              <span>{{ sc.note }}</span>
            </div>
          </Transition>
          <div class="kn-dots">
            <i v-for="(_, i) in scenarios" :key="i" :class="{ on: i === scene }" />
          </div>
        </div>
        <div class="kn-board">
          <div v-for="(d, i) in days" :key="d" class="kn-col" :class="{ blocked: sc.blocked.includes(i) }">
            <small>{{ d }}</small>
          </div>
          <div
            v-for="s in sessions"
            :key="s.id"
            class="kn-sess"
            :data-sport="s.sport"
            :style="{ '--d': sc.place[s.id]![0], '--r': sc.place[s.id]![1] }"
          >
            {{ s.label }}
          </div>
        </div>
      </div>
    </section>

    <!-- ───────────── big numbers ───────────── -->
    <section class="kn-nums">
      <div class="kn-num"><b>1</b><span>coach that knows your swim sets, power and paces</span></div>
      <div class="kn-num"><b>0</b><span>spreadsheets, apps to juggle or plans written in January</span></div>
      <div class="kn-num"><b>7</b><span>days, re-planned every Sunday from how you actually trained</span></div>
    </section>

    <!-- ───────────── readiness ───────────── -->
    <section class="kn-ready" :data-tone="ready[readyIdx]!.tone">
      <div class="kn-ring" aria-hidden="true">
        <i /><i /><i />
      </div>
      <div class="kn-ready-copy">
        <p class="kn-label">Every morning</p>
        <h2>It checks you<br />before the plan.</h2>
        <Transition name="kn-swap" mode="out-in">
          <p :key="readyIdx" class="kn-verdict">
            <b>{{ ready[readyIdx]!.label }}</b>
            <span>{{ ready[readyIdx]!.sub }}</span>
          </p>
        </Transition>
      </div>
    </section>

    <!-- ───────────── close ───────────── -->
    <section class="kn-close">
      <NuxtLink to="/register" class="kn-start">Start<span>→</span></NuxtLink>
      <p>A small invite-only beta for triathletes who train with Garmin.</p>
    </section>

    <footer class="kn-foot">
      <span>© {{ new Date().getFullYear() }} TriPlan</span>
      <nav>
        <NuxtLink to="/privacy">Privacy</NuxtLink>
        <NuxtLink to="/terms">Terms</NuxtLink>
        <NuxtLink to="/legal">Company</NuxtLink>
      </nav>
    </footer>
  </div>
</template>

<style scoped>
.kn {
  /* Fixed palette: this page looks the same in light and dark mode. */
  --kn-accent: 206 40 27;
  --kn-positive: 31 106 61;
  --kn-sport-bike: 26 92 53;
  --kn-sport-run: 206 40 27;
  --kn-sport-swim: 46 92 126;
  --kn-warn: 168 84 0;

  --bg: 239 236 228;
  --ink: 14 14 14;
  --mut: 105 101 92;
  --red: var(--kn-accent);
  --swim: var(--kn-sport-swim);
  --bike: var(--kn-sport-bike);
  --run: var(--kn-sport-run);
  background: rgb(var(--bg));
  color: rgb(var(--ink));
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
  min-height: 100dvh;
}
.kn :where(h1, h2, .kn-num b, .kn-start) {
  font-family: 'Anybody', sans-serif;
}

.kn-bar {
  position: absolute;
  inset: 0 0 auto;
  z-index: 10;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 18px clamp(16px, 4vw, 44px);
  font-size: 13px;
}
.kn-bar nav {
  display: flex;
  gap: 14px;
  align-items: center;
}
.kn-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 700;
}
.kn-mark {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  background: rgb(var(--ink));
  color: rgb(var(--bg));
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 12px;
  border-radius: 4px;
}
.kn-pill {
  display: none;
  padding: 6px 12px;
  border: 1px solid rgb(var(--ink));
  border-radius: 99px;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
}
@media (min-width: 720px) {
  .kn-pill {
    display: inline;
  }
}
.kn-in {
  font-weight: 600;
}

/* hero */
.kn-hero {
  position: relative;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 90px clamp(16px, 4vw, 44px) 40px;
}
.kn-contours {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.kn-contours path {
  fill: none;
  stroke: rgb(var(--ink) / 0.13);
  stroke-width: 1;
}
.kn-contours path.hi {
  stroke: rgb(var(--red) / 0.4);
  stroke-width: 1.4;
}
.kn-words {
  position: relative;
  display: grid;
  line-height: 0.8;
  text-transform: uppercase;
}
.kn-w {
  display: flex;
  align-items: flex-end;
  gap: 14px;
}
.kn-w b {
  font-size: clamp(5rem, 21vw, 19rem);
  font-weight: 900;
  font-variation-settings: 'wdth' 100;
  letter-spacing: -0.02em;
  animation: kn-breathe ease-in-out infinite alternate;
}
.kn-w small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.1em;
  padding-bottom: 2.4vw;
  color: rgb(var(--mut));
  white-space: nowrap;
}
.kn-w--swim b {
  color: rgb(var(--swim));
  animation-duration: 2.3s;
}
.kn-w--bike {
  padding-left: 8vw;
}
.kn-w--bike b {
  color: rgb(var(--bike));
  animation-duration: 0.65s;
}
.kn-w--run {
  padding-left: 18vw;
}
.kn-w--run b {
  color: rgb(var(--run));
  animation-duration: 0.33s;
  animation-timing-function: cubic-bezier(0.5, 0, 0.5, 1);
}
.kn-w:nth-child(1) {
  animation: kn-in 0.9s both;
}
.kn-w:nth-child(2) {
  animation: kn-in 0.9s 0.12s both;
}
.kn-w:nth-child(3) {
  animation: kn-in 0.9s 0.24s both;
}
@media (max-width: 640px) {
  .kn-w {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
  }
  .kn-w small {
    padding: 0 0 10px;
  }
  .kn-w--bike,
  .kn-w--run {
    padding-left: 0;
  }
}
.kn-hero-foot {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-end;
  gap: 24px;
  margin-top: 32px;
}
.kn-hero-foot p {
  max-width: 440px;
  font-size: 15px;
  line-height: 1.6;
}
.kn-cta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.kn-btn {
  padding: 15px 22px;
  background: rgb(var(--ink));
  color: rgb(var(--bg));
  font-weight: 600;
  font-size: 14px;
  border-radius: 4px;
  transition: transform 0.25s cubic-bezier(0.3, 1.6, 0.5, 1), background 0.2s;
}
.kn-btn:hover {
  transform: translate(-3px, -3px);
  box-shadow: 3px 3px 0 rgb(var(--red));
}
.kn-btn--line {
  background: transparent;
  color: rgb(var(--ink));
  box-shadow: inset 0 0 0 1.5px rgb(var(--ink));
}
.kn-btn--line:hover {
  box-shadow:
    inset 0 0 0 1.5px rgb(var(--ink)),
    3px 3px 0 rgb(var(--red));
}

/* tickers */
.kn-tick {
  background: rgb(var(--ink));
  color: rgb(var(--bg));
  padding: 18px 0;
  overflow: hidden;
  transform: rotate(-2deg);
  margin: 0 -20px;
}
.kn-row {
  white-space: nowrap;
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: clamp(1.4rem, 3.6vw, 2.6rem);
  font-variation-settings: 'wdth' 70;
  text-transform: uppercase;
  will-change: transform;
}
.kn-row--out {
  color: transparent;
  -webkit-text-stroke: 1px rgb(var(--bg) / 0.7);
  font-variation-settings: 'wdth' 140;
}

/* week board */
.kn-week {
  padding: clamp(90px, 12vw, 160px) clamp(16px, 4vw, 44px);
}
.kn-sec-head h2,
.kn-ready-copy h2 {
  font-size: clamp(2.6rem, 7vw, 6rem);
  font-weight: 800;
  line-height: 0.9;
  text-transform: uppercase;
  font-variation-settings: 'wdth' 80;
  margin-top: 12px;
}
.kn-sec-head h2 span {
  color: rgb(var(--red));
  display: inline-block;
  animation: kn-shuffle 3.2s ease-in-out infinite;
}
.kn-label {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: rgb(var(--mut));
}
.kn-board-wrap {
  margin-top: 44px;
  display: grid;
  gap: 18px;
}
.kn-scene {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  min-height: 48px;
}
.kn-scene-in {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  align-items: baseline;
}
.kn-scene-in b {
  font-family: 'Anybody', sans-serif;
  font-size: 22px;
  font-weight: 800;
  text-transform: uppercase;
}
.kn-scene-in span {
  color: rgb(var(--mut));
  font-size: 14px;
}
.kn-dots {
  display: flex;
  gap: 6px;
}
.kn-dots i {
  width: 24px;
  height: 4px;
  background: rgb(var(--ink) / 0.15);
  transition: background 0.3s;
}
.kn-dots i.on {
  background: rgb(var(--red));
}
.kn-board {
  --col: calc(100% / 7);
  position: relative;
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  height: 250px;
  border: 1.5px solid rgb(var(--ink));
  background: white;
}
.kn-col {
  border-right: 1px solid rgb(var(--ink) / 0.12);
  padding: 10px 6px;
  transition: background 0.5s;
}
.kn-col:last-of-type {
  border-right: 0;
}
.kn-col small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  text-transform: uppercase;
  color: rgb(var(--mut));
}
.kn-col.blocked {
  background: repeating-linear-gradient(-45deg, transparent 0 7px, rgb(var(--red) / 0.1) 7px 14px);
}
.kn-sess {
  position: absolute;
  left: calc(var(--col) * var(--d) + 5px);
  top: calc(44px + var(--r) * 96px);
  width: calc(var(--col) - 10px);
  height: 84px;
  padding: 8px;
  color: white;
  font-size: clamp(9px, 1.3vw, 13px);
  font-weight: 600;
  line-height: 1.2;
  border-radius: 3px;
  transition:
    left 0.9s cubic-bezier(0.7, 0, 0.2, 1),
    top 0.9s cubic-bezier(0.7, 0, 0.2, 1);
}
.kn-sess[data-sport='swim'] {
  background: rgb(var(--swim));
}
.kn-sess[data-sport='bike'] {
  background: rgb(var(--bike));
}
.kn-sess[data-sport='run'] {
  background: rgb(var(--run));
}
.kn-sess[data-sport='strength'] {
  background: rgb(var(--ink));
}

/* numbers */
.kn-nums {
  display: grid;
  border-top: 1.5px solid rgb(var(--ink));
}
@media (min-width: 900px) {
  .kn-nums {
    grid-template-columns: repeat(3, 1fr);
  }
}
.kn-num {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 30px clamp(16px, 4vw, 44px);
  border-bottom: 1.5px solid rgb(var(--ink));
}
@media (min-width: 900px) {
  .kn-num + .kn-num {
    border-left: 1.5px solid rgb(var(--ink));
  }
}
.kn-num b {
  font-size: clamp(6rem, 14vw, 11rem);
  font-weight: 900;
  line-height: 0.8;
  font-variation-settings: 'wdth' 50;
  transition: font-variation-settings 0.6s cubic-bezier(0.3, 1.4, 0.5, 1);
}
.kn-num:hover b {
  font-variation-settings: 'wdth' 150;
  color: rgb(var(--red));
}
.kn-num span {
  max-width: 220px;
  font-size: 14px;
  line-height: 1.5;
}

/* readiness */
.kn-ready {
  --tone: var(--kn-positive);
  display: grid;
  gap: 40px;
  align-items: center;
  padding: clamp(90px, 12vw, 160px) clamp(16px, 4vw, 44px);
  background: rgb(var(--ink));
  color: rgb(var(--bg));
  transition: background 0.6s;
}
.kn-ready[data-tone='warn'] {
  --tone: var(--kn-warn);
}
.kn-ready[data-tone='danger'] {
  --tone: var(--red);
}
@media (min-width: 900px) {
  .kn-ready {
    grid-template-columns: 1fr 1.2fr;
  }
}
.kn-ring {
  position: relative;
  width: min(70vw, 360px);
  aspect-ratio: 1;
  margin-inline: auto;
}
.kn-ring i {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 2px solid rgb(var(--tone));
  transition: border-color 0.6s;
  animation: kn-pulse 2.6s ease-out infinite;
}
.kn-ring i:nth-child(2) {
  animation-delay: 0.85s;
}
.kn-ring i:nth-child(3) {
  animation-delay: 1.7s;
}
.kn-ring::after {
  content: '';
  position: absolute;
  inset: 30%;
  border-radius: 50%;
  background: rgb(var(--tone));
  transition: background 0.6s;
  animation: kn-beat 1s ease-in-out infinite;
}
.kn-ready .kn-label {
  color: rgb(var(--bg) / 0.6);
}
.kn-verdict {
  display: grid;
  gap: 6px;
  margin-top: 28px;
  padding-left: 16px;
  border-left: 4px solid rgb(var(--tone));
}
.kn-verdict b {
  font-family: 'Anybody', sans-serif;
  font-size: clamp(1.6rem, 3.4vw, 2.4rem);
  font-weight: 800;
  text-transform: uppercase;
  color: rgb(var(--tone));
}
.kn-verdict span {
  font-size: 14px;
  color: rgb(var(--bg) / 0.7);
}

/* close */
.kn-close {
  padding: clamp(80px, 12vw, 150px) clamp(16px, 4vw, 44px);
  text-align: center;
}
.kn-start {
  display: inline-flex;
  align-items: center;
  gap: 0.1em;
  font-size: clamp(5rem, 22vw, 18rem);
  font-weight: 900;
  line-height: 0.85;
  text-transform: uppercase;
  font-variation-settings: 'wdth' 60;
  transition:
    font-variation-settings 0.7s cubic-bezier(0.3, 1.3, 0.5, 1),
    color 0.3s;
}
.kn-start span {
  color: rgb(var(--red));
  transition: transform 0.5s;
}
.kn-start:hover {
  font-variation-settings: 'wdth' 140;
}
.kn-start:hover span {
  transform: translateX(0.12em);
}
.kn-close p {
  margin-top: 18px;
  color: rgb(var(--mut));
}
.kn-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 16px;
  padding: 24px clamp(16px, 4vw, 44px);
  border-top: 1.5px solid rgb(var(--ink));
  font-size: 12px;
}
.kn-foot nav {
  display: flex;
  gap: 18px;
}

.kn-swap-enter-active,
.kn-swap-leave-active {
  transition: all 0.35s;
}
.kn-swap-enter-from {
  opacity: 0;
  transform: translateY(12px);
}
.kn-swap-leave-to {
  opacity: 0;
  transform: translateY(-12px);
}

@keyframes kn-breathe {
  from {
    font-variation-settings: 'wdth' 62;
  }
  to {
    font-variation-settings: 'wdth' 128;
  }
}
@keyframes kn-in {
  from {
    opacity: 0;
    transform: translateY(60px) skewY(4deg);
  }
}
@keyframes kn-shuffle {
  0%,
  20% {
    transform: none;
  }
  30% {
    transform: translateX(0.3em) rotate(-3deg);
  }
  45%,
  100% {
    transform: none;
  }
}
@keyframes kn-pulse {
  from {
    transform: scale(0.45);
    opacity: 1;
  }
  to {
    transform: scale(1);
    opacity: 0;
  }
}
@keyframes kn-beat {
  50% {
    transform: scale(0.92);
  }
}
@media (prefers-reduced-motion: reduce) {
  .kn *,
  .kn *::before,
  .kn *::after {
    animation: none !important;
    transition: none !important;
  }
}
</style>
