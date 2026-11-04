<script setup lang="ts">
/**
 * Landing design 1, "Draft" (generalist: running, cycling or triathlon).
 * Swiss grid, one signal orange. The hero is a live week: drag a life event
 * onto it (or tap it) and the coach redrafts the week, every change with its
 * reason. Then session analysis and recovery, tied back to why Tuesday moved.
 */
import { DEMO_EVENTS, DEMO_MODES, demoHrv, demoSession, placeWeek, polyline, weekChanges, weekMinutes, type DemoEvent, type DemoMode } from '~/utils/landing-demo'

definePageMeta({ layout: false })
useHead({
  title: 'Draft · Plans change. Yours should too.',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,300..900&display=swap' },
  ],
})

const mode = ref<DemoMode>('run')
const event = ref<DemoEvent['key']>('planned')
const over = ref(false)
const ev = computed(() => DEMO_EVENTS.find((e) => e.key === event.value)!)
const changes = computed(() => weekChanges(mode.value, event.value))
const minutes = computed(() => weekMinutes(placeWeek(mode.value, event.value)))
const fmtH = (m: number) => `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`

function apply(k: DemoEvent['key']) {
  event.value = event.value === k ? 'planned' : k
}
function showLowHrv() {
  event.value = 'lowhrv'
  document.querySelector('.dr-board')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
function onDragStart(e: DragEvent, k: string) {
  e.dataTransfer?.setData('text/plain', k)
}
function onDrop(e: DragEvent) {
  over.value = false
  const k = e.dataTransfer?.getData('text/plain') as DemoEvent['key'] | undefined
  if (k) event.value = k
}

// Analysis data
const session = demoSession()
const power = polyline(session.map((p) => p.power), 1000, 180, 0, 300)
const hr = polyline(session.map((p) => p.hr), 1000, 180, 90, 190)
const reps = [1, 2, 3].map((r) => {
  const pts = session.filter((p) => p.rep === r)
  return { r, x0: (pts[0]!.t / 4200) * 1000, x1: (pts.at(-1)!.t / 4200) * 1000, hr: Math.round(pts.slice(-6).reduce((a, p) => a + p.hr, 0) / 6) }
})
const hrv = demoHrv()
const base = hrv.reduce((a, p) => a + p.hrv, 0) / hrv.length

const seen = reactive<Record<string, boolean>>({})
let io: IntersectionObserver | undefined
onMounted(() => {
  io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (seen[(e.target as HTMLElement).dataset.s!] = true)), { threshold: 0.3 })
  document.querySelectorAll<HTMLElement>('[data-s]').forEach((n) => io!.observe(n))
})
onBeforeUnmount(() => io?.disconnect())
</script>

<template>
  <div class="dr">
    <header class="dr-bar">
      <NuxtLink to="/welcome" class="dr-logo">Draft<i>.</i></NuxtLink>
      <nav>
        <span class="dr-tag">Private beta</span>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="dr-pill">Get an invite</NuxtLink>
      </nav>
    </header>

    <!-- hero -->
    <section class="dr-hero">
      <div class="dr-col dr-col--copy">
        <p class="dr-k">01 — An AI coach for endurance athletes</p>
        <h1>Plans change.<br /><span>Yours should too.</span></h1>
        <p class="dr-lede">
          A coach that reads every session and every night of sleep from your watch, then redrafts your week the moment life gets in the way. Running, cycling
          or triathlon.
        </p>
        <div class="dr-modes" role="tablist" aria-label="Sport">
          <button v-for="m in DEMO_MODES" :key="m.key" role="tab" :aria-selected="mode === m.key" :class="{ on: mode === m.key }" @click="mode = m.key">{{ m.label }}</button>
        </div>
      </div>

      <div class="dr-col dr-col--board">
        <div class="dr-events">
          <span class="dr-k">Drag something into the week ↓</span>
          <div class="dr-chips">
            <button
              v-for="e in DEMO_EVENTS.slice(1)"
              :key="e.key"
              draggable="true"
              class="dr-chip"
              :class="{ on: event === e.key }"
              @dragstart="onDragStart($event, e.key)"
              @click="apply(e.key)"
            >
              <i>+</i>{{ e.label }}
            </button>
          </div>
        </div>
        <div class="dr-board" :class="{ over }" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="onDrop">
          <LandingWeekBoard :mode="mode" :event="event" />
        </div>
        <div class="dr-log" aria-live="polite">
          <div class="dr-log-head">
            <span>{{ ev.label }}</span>
            <span>{{ fmtH(minutes) }} this week</span>
          </div>
          <p class="dr-trigger">{{ ev.trigger }}</p>
          <TransitionGroup name="dr-line" tag="ol">
            <li v-for="(c, i) in changes" :key="mode + event + i" :style="{ transitionDelay: i * 0.12 + 's' }">{{ c }}</li>
          </TransitionGroup>
          <p v-if="!changes.length" class="dr-hint">Drop “Away Tue–Thu”, “Low HRV” or “Short on time” on the week.</p>
        </div>
      </div>
    </section>

    <!-- analysis -->
    <section class="dr-sec" data-s="a" :class="{ in: seen.a }">
      <div class="dr-col dr-col--copy">
        <p class="dr-k">02 — Every session, read properly</p>
        <h2>The reps, not the average.</h2>
        <p>It finds your real work intervals, not the auto-laps, and tells you what they mean: whether the heart rate held, where you faded, what that says about your threshold.</p>
      </div>
      <div class="dr-col">
        <svg viewBox="0 0 1000 220" class="dr-chart" preserveAspectRatio="none">
          <rect v-for="r in reps" :key="r.r" :x="r.x0" y="0" :width="r.x1 - r.x0" height="180" class="dr-rep" />
          <polyline :points="power" class="dr-pw" pathLength="1" />
          <polyline :points="hr" class="dr-hr" pathLength="1" />
          <text v-for="r in reps" :key="'t' + r.r" :x="(r.x0 + r.x1) / 2" y="206" text-anchor="middle" class="dr-lbl">Rep {{ r.r }} · {{ r.hr }} bpm</text>
        </svg>
        <div class="dr-facts">
          <div><b>3 × 12′</b><span>found from the watch laps</span></div>
          <div><b>235 W</b><span>held on every rep</span></div>
          <div><b class="hot">+4 bpm</b><span>drift on rep 3: fine</span></div>
        </div>
      </div>
    </section>

    <!-- recovery -->
    <section class="dr-sec" data-s="h" :class="{ in: seen.h }">
      <div class="dr-col dr-col--copy">
        <p class="dr-k">03 — Recovery, against your own normal</p>
        <h2>That’s why Tuesday moved.</h2>
        <p>Heart-rate variability and resting heart rate, compared with your own 60-day baseline. One bad night is noise. Three is a signal, and the week bends around it.</p>
        <button class="dr-link" @click="showLowHrv">Show me the low-HRV week ↑</button>
      </div>
      <div class="dr-col">
        <div class="dr-hrv">
          <span class="dr-base" :style="{ bottom: `${((base - 40) / 40) * 100}%` }"><i>60-day baseline</i></span>
          <span
            v-for="p in hrv"
            :key="p.day"
            class="dr-bar"
            :class="{ low: p.day >= hrv.length - 3 }"
            :style="{ height: `${((p.hrv - 40) / 40) * 100}%`, transitionDelay: p.day * 0.012 + 's' }"
          />
        </div>
        <div class="dr-facts">
          <div><b>62 ms</b><span>your baseline</span></div>
          <div><b class="hot">−14%</b><span>this morning</span></div>
          <div><b>+5 bpm</b><span>resting HR</span></div>
        </div>
      </div>
    </section>

    <!-- also -->
    <section class="dr-grid">
      <article><b>04</b><h3>Sent to your watch</h3><p>Every session is a structured workout with your paces, power and HR caps. Accept the week and it’s on your Garmin.</p></article>
      <article><b>05</b><h3>Ask it anything</h3><p>“Can I race Saturday?” “Why was that run so hard?” It answers from your data, not from a template.</p></article>
      <article><b>06</b><h3>It remembers</h3><p>Injuries, tests, the hotel with no pool. A notebook you can read and edit, so advice in March knows October.</p></article>
    </section>

    <section class="dr-cta">
      <h2>Stop rewriting<br />your plan by hand.</h2>
      <NuxtLink to="/register" class="dr-pill dr-pill--big">Get an invite</NuxtLink>
    </section>

    <footer class="dr-foot">
      <span>© {{ new Date().getFullYear() }} Draft</span>
      <nav>
        <NuxtLink to="/privacy">Privacy</NuxtLink>
        <NuxtLink to="/terms">Terms</NuxtLink>
        <NuxtLink to="/legal">Company</NuxtLink>
      </nav>
    </footer>
  </div>
</template>

<style scoped>
.dr {
  --paper: 243 242 238;
  --ink: 17 17 17;
  --mid: 110 108 102;
  --rule: 17 17 17;
  --sig: 255 79 0;
  --swim: 0 112 192;
  --bike: 0 146 92;
  --run: 17 17 17;
  background: rgb(var(--paper));
  color: rgb(var(--ink));
  font-family: 'Archivo', system-ui, sans-serif;
  font-variation-settings: 'wdth' 100;
  overflow-x: clip;
  min-height: 100dvh;
}
.dr :where(h1, h2, h3, .dr-logo, .dr-facts b, .dr-grid b) {
  font-variation-settings: 'wdth' 72;
  letter-spacing: -0.02em;
}
.dr-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px clamp(16px, 3vw, 40px);
  border-bottom: 2px solid rgb(var(--rule));
  font-size: 14px;
}
.dr-logo {
  font-size: 28px;
  font-weight: 800;
}
.dr-logo i {
  color: rgb(var(--sig));
  font-style: normal;
}
.dr-bar nav {
  display: flex;
  gap: 18px;
  align-items: center;
}
.dr-tag {
  display: none;
  color: rgb(var(--mid));
}
@media (min-width: 760px) {
  .dr-tag {
    display: inline;
  }
}
.dr-pill {
  padding: 10px 16px;
  background: rgb(var(--sig));
  color: white;
  font-weight: 700;
  transition: background 0.2s;
}
.dr-pill:hover {
  background: rgb(var(--ink));
}
.dr-pill--big {
  display: inline-block;
  padding: 18px 28px;
  font-size: 18px;
  margin-top: 28px;
}

.dr-hero,
.dr-sec {
  display: grid;
  border-bottom: 2px solid rgb(var(--rule));
}
@media (min-width: 1000px) {
  .dr-hero,
  .dr-sec {
    grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
  }
  .dr-col + .dr-col {
    border-left: 2px solid rgb(var(--rule));
  }
}
.dr-col {
  padding: clamp(24px, 4vw, 56px) clamp(16px, 3vw, 40px);
  min-width: 0;
}
.dr-k {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: rgb(var(--mid));
}
.dr h1 {
  font-size: clamp(3.2rem, 7.6vw, 7.4rem);
  font-weight: 800;
  line-height: 0.88;
  margin: 18px 0 26px;
}
.dr h1 span {
  color: rgb(var(--sig));
}
.dr h1,
.dr-lede {
  animation: dr-rise 0.8s cubic-bezier(0.2, 0.7, 0.2, 1) both;
}
.dr-lede {
  animation-delay: 0.15s;
  font-size: 18px;
  line-height: 1.5;
  max-width: 34ch;
}
.dr-modes {
  display: inline-flex;
  margin-top: 30px;
  border: 2px solid rgb(var(--ink));
}
.dr-modes button {
  padding: 10px 14px;
  font-weight: 600;
  font-size: 14px;
}
.dr-modes button + button {
  border-left: 2px solid rgb(var(--ink));
}
.dr-modes button.on {
  background: rgb(var(--ink));
  color: rgb(var(--paper));
}

.dr-events {
  display: grid;
  gap: 10px;
  margin-bottom: 16px;
}
.dr-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.dr-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border: 2px dashed rgb(var(--ink));
  font-weight: 600;
  font-size: 14px;
  cursor: grab;
  transition:
    transform 0.2s,
    background 0.2s;
}
.dr-chip i {
  font-style: normal;
  color: rgb(var(--sig));
  font-weight: 800;
}
.dr-chip:hover {
  transform: translateY(-2px) rotate(-1deg);
}
.dr-chip.on {
  border-style: solid;
  background: rgb(var(--sig));
  border-color: rgb(var(--sig));
  color: white;
}
.dr-chip.on i {
  color: white;
}
.dr-board {
  border: 2px solid rgb(var(--ink));
  background: white;
  padding: 0 0 6px 6px;
  transition: box-shadow 0.2s;
}
.dr-board.over {
  box-shadow: 0 0 0 6px rgb(var(--sig) / 0.35);
}
.dr-board :deep(.wb-day) {
  border-right: 1px solid rgb(var(--ink) / 0.12);
}
.dr-board :deep(.wb--rows .wb-day) {
  border-right: 0;
  border-bottom: 1px solid rgb(var(--ink) / 0.12);
}
.dr-board :deep(.wb-day.blocked) {
  background: repeating-linear-gradient(-45deg, transparent 0 6px, rgb(var(--sig) / 0.12) 6px 12px);
}
.dr-board :deep(.wb-dl) {
  font-weight: 700;
}
.dr-board :deep(.wb-s) {
  margin-top: 0;
  background: rgb(var(--ink));
  color: white;
}
.dr-board :deep(.wb-s[data-sport='swim']) {
  background: rgb(var(--swim));
}
.dr-board :deep(.wb-s[data-sport='bike']) {
  background: rgb(var(--bike));
}
.dr-board :deep(.wb-s[data-sport='strength']) {
  background: rgb(var(--mid));
}
.dr-board :deep(.wb-s[data-intensity='hard'])::after {
  content: '';
  position: absolute;
  top: 0;
  right: 0;
  border-style: solid;
  border-width: 0 12px 12px 0;
  border-color: transparent rgb(var(--sig)) transparent transparent;
}
.dr-board :deep(.wb-s.changed) {
  outline: 3px solid rgb(var(--sig));
  outline-offset: -3px;
}
.dr-log {
  margin-top: 16px;
}
.dr-log-head {
  display: flex;
  justify-content: space-between;
  font-weight: 700;
  font-variation-settings: 'wdth' 80;
  font-size: 20px;
  padding-bottom: 8px;
  border-bottom: 2px solid rgb(var(--ink));
}
.dr-trigger {
  margin: 10px 0;
  color: rgb(var(--mid));
  font-size: 14px;
}
.dr-log ol {
  display: grid;
  gap: 6px;
  counter-reset: c;
}
.dr-log li {
  counter-increment: c;
  display: flex;
  gap: 10px;
  font-size: 15px;
}
.dr-log li::before {
  content: counter(c, decimal-leading-zero);
  color: rgb(var(--sig));
  font-weight: 700;
}
.dr-hint {
  font-size: 14px;
  color: rgb(var(--mid));
}
.dr-line-enter-active {
  transition: all 0.45s;
}
.dr-line-enter-from {
  opacity: 0;
  transform: translateX(-16px);
}
.dr-line-leave-active {
  display: none;
}

.dr-sec h2,
.dr-cta h2 {
  font-size: clamp(2.4rem, 5vw, 4.6rem);
  font-weight: 800;
  line-height: 0.92;
  margin: 16px 0 18px;
}
.dr-sec p:not(.dr-k) {
  font-size: 17px;
  line-height: 1.55;
  max-width: 40ch;
}
.dr-link {
  margin-top: 20px;
  font-weight: 700;
  border-bottom: 2px solid rgb(var(--sig));
}
.dr-chart {
  width: 100%;
  height: 240px;
  overflow: visible;
}
.dr-rep {
  fill: rgb(var(--sig) / 0.1);
}
.dr-pw,
.dr-hr {
  fill: none;
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  transition: stroke-dashoffset 2.2s cubic-bezier(0.6, 0, 0.3, 1);
}
.dr-pw {
  stroke: rgb(var(--ink));
}
.dr-hr {
  stroke: rgb(var(--sig));
  transition-delay: 0.4s;
}
.dr-sec.in .dr-pw,
.dr-sec.in .dr-hr {
  stroke-dashoffset: 0;
}
.dr-lbl {
  font-size: 22px;
  font-weight: 600;
  fill: rgb(var(--mid));
}
.dr-facts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-top: 24px;
  border-top: 2px solid rgb(var(--ink));
}
.dr-facts div {
  display: grid;
  gap: 4px;
  padding: 14px 10px 0 0;
}
.dr-facts b {
  font-size: clamp(1.6rem, 3.4vw, 2.6rem);
  font-weight: 800;
}
.dr-facts b.hot {
  color: rgb(var(--sig));
}
.dr-facts span {
  font-size: 13px;
  color: rgb(var(--mid));
}
.dr-hrv {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 220px;
}
.dr-bar {
  flex: 1;
  background: rgb(var(--ink));
  transform-origin: bottom;
  transform: scaleY(0);
  transition: transform 0.6s cubic-bezier(0.3, 1.2, 0.5, 1);
}
.dr-bar.low {
  background: rgb(var(--sig));
}
.dr-sec.in .dr-bar {
  transform: none;
}
.dr-base {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 2px dashed rgb(var(--sig));
  z-index: 1;
}
.dr-base i {
  position: absolute;
  right: 0;
  top: -24px;
  font-style: normal;
  font-size: 12px;
  font-weight: 700;
  color: rgb(var(--sig));
}

.dr-grid {
  display: grid;
  border-bottom: 2px solid rgb(var(--rule));
}
@media (min-width: 900px) {
  .dr-grid {
    grid-template-columns: repeat(3, 1fr);
  }
  .dr-grid article + article {
    border-left: 2px solid rgb(var(--rule));
  }
}
.dr-grid article {
  padding: 32px clamp(16px, 3vw, 40px) 40px;
  border-bottom: 2px solid rgb(var(--rule));
}
@media (min-width: 900px) {
  .dr-grid article {
    border-bottom: 0;
  }
}
.dr-grid b {
  font-size: 14px;
  color: rgb(var(--sig));
}
.dr-grid h3 {
  font-size: 30px;
  font-weight: 800;
  margin: 10px 0;
}
.dr-grid p {
  line-height: 1.55;
  color: rgb(var(--mid));
}
.dr-cta {
  padding: clamp(60px, 10vw, 120px) clamp(16px, 3vw, 40px);
}
.dr-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 18px clamp(16px, 3vw, 40px);
  border-top: 2px solid rgb(var(--rule));
  font-size: 13px;
}
.dr-foot nav {
  display: flex;
  gap: 18px;
}
@keyframes dr-rise {
  from {
    opacity: 0;
    transform: translateY(30px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .dr *,
  .dr *::after {
    animation: none !important;
    transition: none !important;
  }
}
</style>
