<script setup lang="ts">
/**
 * Landing design 4, "Taper" (triathlon). An engineering datasheet for your
 * training. Drag the scrubber through a real session and the readouts follow.
 * The replan is a diff of the week, typed out like a command. Recovery is a
 * spec table with flagged rows. Mono, safety yellow, hairlines.
 */
import { DEMO_DAYS, DEMO_EVENTS, demoHrv, demoSession, placeWeek, polyline, weekChanges, weekMinutes, type DemoEvent } from '~/utils/landing-demo'

definePageMeta({ layout: false })
useHead({
  title: 'Taper · Training intelligence, documented',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans+Condensed:wght@500;600;700&display=swap' },
  ],
})

/* scope */
const session = demoSession()
const W = 1000
const H = 240
const pw = polyline(session.map((s) => s.power), W, H, 0, 320)
const hr = polyline(session.map((s) => s.hr), W, H, 80, 200)
const scope = ref<SVGSVGElement | null>(null)
const pos = ref(0.42)
const dragging = ref(false)
const sample = computed(() => session[Math.min(session.length - 1, Math.round(pos.value * (session.length - 1)))]!)
const clock = computed(() => {
  const t = sample.value.t
  return `${String(Math.floor(t / 3600)).padStart(1, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
})
const note = computed(() => {
  const s = sample.value
  if (s.rep === 3) return 'Rep 3 · HR +4 bpm vs rep 1 at equal power: mild drift, short night.'
  if (s.rep) return `Rep ${s.rep} · on target, HR settled within 90 s.`
  if (s.t < 900) return 'Warm-up · HR lagging power as expected.'
  if (s.t > 3600) return 'Cool-down · HR back under 130 in 4 min.'
  return 'Recovery · 3 min easy between reps.'
})
function setPos(clientX: number) {
  const r = scope.value?.getBoundingClientRect()
  if (!r) return
  pos.value = Math.min(1, Math.max(0, (clientX - r.left) / r.width))
}
function down(e: PointerEvent) {
  dragging.value = true
  ;(e.target as Element).setPointerCapture?.(e.pointerId)
  setPos(e.clientX)
}

/* diff */
const event = ref<DemoEvent['key']>('travel')
const typed = ref('')
const cmd = computed(() => `taper replan --event ${event.value} --sport tri`)
let typeTimer: ReturnType<typeof setInterval> | undefined
watch(
  event,
  () => {
    clearInterval(typeTimer)
    typed.value = ''
    let i = 0
    typeTimer = setInterval(() => {
      typed.value = cmd.value.slice(0, ++i)
      if (i >= cmd.value.length) clearInterval(typeTimer)
    }, 22)
  },
  { immediate: false },
)
const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m}′`)
const line = (s: { d: number; s: number; sport: string; title: string; min: number }) =>
  `${DEMO_DAYS[s.d]}  ${s.sport.padEnd(8)} ${s.title.padEnd(18)} ${fmtMin(s.min)}`
const diff = computed(() => {
  const before = placeWeek('tri', 'planned')
  const after = placeWeek('tri', event.value)
  const out: { k: ' ' | '-' | '+'; t: string; d: number }[] = []
  after.forEach((a, i) => {
    const b = before[i]!
    if (!a.changed) out.push({ k: ' ', t: line(b), d: b.d })
    else {
      out.push({ k: '-', t: line(b), d: b.d })
      if (!a.dropped) out.push({ k: '+', t: line(a), d: a.d + 0.01 })
    }
  })
  return out.sort((x, y) => x.d - y.d)
})
const stat = computed(() => {
  const a = weekMinutes(placeWeek('tri', 'planned'))
  const b = weekMinutes(placeWeek('tri', event.value))
  return { a, b, pct: Math.round(((b - a) / a) * 100) }
})

/* recovery table */
const hrvSeries = demoHrv().slice(-14).map((p) => p.hrv)
const spark = (v: number[]) => polyline(v, 120, 26)
const rows = [
  { m: 'HRV (rmssd)', today: '53 ms', base: '62 ± 4', z: '−2.1', flag: true, s: hrvSeries },
  { m: 'Resting HR', today: '53 bpm', base: '48 ± 2', z: '+2.4', flag: true, s: [48, 47, 49, 48, 48, 47, 48, 49, 48, 48, 50, 51, 52, 53] },
  { m: 'Sleep', today: '5 h 40', base: '7 h 10', z: '−1.6', flag: true, s: [7.2, 7, 7.4, 6.9, 7.1, 7.3, 7, 7.2, 6.8, 7.1, 6.5, 6.2, 6, 5.7] },
  { m: 'Form (TSB)', today: '−12', base: 'productive', z: '·', flag: false, s: [-4, -6, -8, -5, -9, -11, -8, -10, -12, -9, -11, -13, -12, -12] },
  { m: 'Run decoupling', today: '3.1 %', base: '< 5 %', z: '·', flag: false, s: [5, 4.6, 4.8, 4.1, 4.4, 3.9, 4, 3.7, 3.5, 3.6, 3.3, 3.4, 3.2, 3.1] },
]

onMounted(() => {
  event.value = 'planned'
  nextTick(() => (event.value = 'travel'))
})
onBeforeUnmount(() => clearInterval(typeTimer))
</script>

<template>
  <div class="tp">
    <header class="tp-bar">
      <NuxtLink to="/welcome" class="tp-logo">TAPER<sup>β</sup></NuxtLink>
      <span class="tp-doc">DS-001 · Training intelligence for triathletes · Rev 2026.11</span>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="tp-btn tp-btn--sm">Request unit</NuxtLink>
      </nav>
    </header>

    <!-- §1 hero + scope -->
    <section class="tp-hero">
      <div class="tp-title">
        <p class="tp-s">§1 · Overview</p>
        <h1>Know exactly<br /><mark>why</mark> today<br />looks like this.</h1>
        <p class="tp-lede">An AI triathlon coach that shows its working. It reads every session, every night and every rule, and tells you what changed and why.</p>
        <NuxtLink to="/register" class="tp-btn">Request an invite →</NuxtLink>
      </div>
      <figure class="tp-scope">
        <figcaption>
          <span>FIG. 1 · Threshold 3 × 12′ · drag to inspect</span>
          <span>{{ clock }}</span>
        </figcaption>
        <svg
          ref="scope"
          :viewBox="`0 0 ${W} ${H}`"
          preserveAspectRatio="none"
          class="tp-svg"
          @pointerdown="down"
          @pointermove="dragging && setPos($event.clientX)"
          @pointerup="dragging = false"
          @pointercancel="dragging = false"
        >
          <g class="tp-grid">
            <line v-for="i in 9" :key="'v' + i" :x1="i * 100" :x2="i * 100" y1="0" :y2="H" />
            <line v-for="i in 5" :key="'h' + i" x1="0" :x2="W" :y1="i * 40" :y2="i * 40" />
          </g>
          <polyline :points="pw" class="tp-pw" />
          <polyline :points="hr" class="tp-hr" />
          <line :x1="pos * W" :x2="pos * W" y1="0" :y2="H" class="tp-cursor" />
        </svg>
        <div class="tp-read">
          <div><small>Power</small><b>{{ sample.power }}<i>W</i></b></div>
          <div><small>Heart rate</small><b>{{ sample.hr }}<i>bpm</i></b></div>
          <div><small>Segment</small><b>{{ sample.rep ? `Rep ${sample.rep}` : '—' }}</b></div>
        </div>
        <p class="tp-note">▸ {{ note }}</p>
      </figure>
    </section>

    <!-- §2 diff -->
    <section class="tp-sec">
      <div class="tp-side">
        <p class="tp-s">§2 · Re-planning</p>
        <h2>Your week,<br />as a diff.</h2>
        <p>Something changes, the coach re-plans, and you see every line it touched. Nothing is applied until you accept.</p>
        <div class="tp-tabs">
          <button v-for="e in DEMO_EVENTS.slice(1)" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.key }}</button>
        </div>
      </div>
      <div class="tp-term">
        <div class="tp-term-bar"><i /><i /><i /><span>week-46.plan</span></div>
        <pre class="tp-cmd"><span>$</span> {{ typed }}<b class="tp-caret" /></pre>
        <pre class="tp-diff"><TransitionGroup name="tp-row"><span v-for="(l, i) in diff" :key="event + i + l.t" :class="'k' + (l.k === ' ' ? 'n' : l.k === '-' ? 'm' : 'p')" :style="{ transitionDelay: 0.6 + i * 0.04 + 's' }">{{ l.k }} {{ l.t }}</span></TransitionGroup></pre>
        <div class="tp-check">
          <span>✓ hard days not back-to-back</span>
          <span>✓ quality sessions kept</span>
          <span>Δ volume {{ stat.pct }}% ({{ fmtMin(stat.a) }} → {{ fmtMin(stat.b) }})</span>
        </div>
        <ul class="tp-why">
          <li v-for="c in weekChanges('tri', event)" :key="c"># {{ c }}</li>
        </ul>
      </div>
    </section>

    <!-- §3 recovery -->
    <section class="tp-sec">
      <div class="tp-side">
        <p class="tp-s">§3 · Recovery</p>
        <h2>Measured against<br /><mark>your</mark> normal.</h2>
        <p>Every metric is compared with your own rolling baseline. Flagged rows change the plan; the rest is just context.</p>
      </div>
      <table class="tp-table">
        <thead>
          <tr><th>Metric</th><th>Today</th><th>Baseline</th><th>z</th><th>14 d</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.m" :class="{ flag: r.flag }">
            <td>{{ r.m }}</td>
            <td>{{ r.today }}</td>
            <td>{{ r.base }}</td>
            <td>{{ r.z }}</td>
            <td><svg viewBox="0 0 120 26" class="tp-spark"><polyline :points="spark(r.s)" /></svg></td>
          </tr>
        </tbody>
      </table>
    </section>

    <!-- §4 spec -->
    <section class="tp-sec tp-spec">
      <p class="tp-s">§4 · Specifications</p>
      <dl>
        <div><dt>Inputs</dt><dd>Garmin Connect, intervals.icu: activities, FIT files, sleep, HRV, resting HR</dd></div>
        <div><dt>Analysis</dt><dd>Real reps from watch laps · decoupling · 100 m swim splits · pace-adjusted run form</dd></div>
        <div><dt>Planning</dt><dd>Season outline → weekly drafts · hard-day rules · load caps · readiness adjust</dd></div>
        <div><dt>Outputs</dt><dd>Structured workouts on your watch · coach answers · race predictions</dd></div>
        <div><dt>Memory</dt><dd>A notebook of tests, injuries and constraints you can read and edit</dd></div>
        <div><dt>Availability</dt><dd>Private beta · invite only</dd></div>
      </dl>
    </section>

    <section class="tp-end">
      <h2>Fewer guesses.<br /><mark>Better</mark> race day.</h2>
      <NuxtLink to="/register" class="tp-btn">Request an invite →</NuxtLink>
    </section>

    <footer class="tp-foot">
      <span>© {{ new Date().getFullYear() }} Taper · DS-001</span>
      <nav>
        <NuxtLink to="/privacy">Privacy</NuxtLink>
        <NuxtLink to="/terms">Terms</NuxtLink>
        <NuxtLink to="/legal">Company</NuxtLink>
      </nav>
    </footer>
  </div>
</template>

<style scoped>
.tp {
  --paper: 238 237 230;
  --ink: 20 20 18;
  --mid: 102 100 92;
  --hair: 20 20 18;
  --hi: 255 221 0;
  --red: 214 51 34;
  --green: 22 128 72;
  background: rgb(var(--paper));
  color: rgb(var(--ink));
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  font-size: 14px;
  overflow-x: clip;
  min-height: 100dvh;
}
.tp :where(h1, h2, .tp-logo, .tp-read b) {
  font-family: 'IBM Plex Sans Condensed', sans-serif;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.tp mark {
  background: linear-gradient(transparent 12%, rgb(var(--hi)) 12% 88%, transparent 88%);
  color: inherit;
  padding: 0 0.08em;
}
.tp-bar {
  display: flex;
  align-items: center;
  gap: 16px;
  justify-content: space-between;
  padding: 12px clamp(16px, 3vw, 40px);
  border-bottom: 1px solid rgb(var(--hair));
  font-size: 12px;
}
.tp-logo {
  font-size: 24px;
}
.tp-logo sup {
  font-size: 12px;
  color: rgb(var(--red));
}
.tp-doc {
  display: none;
  color: rgb(var(--mid));
}
@media (min-width: 900px) {
  .tp-doc {
    display: inline;
  }
}
.tp-bar nav {
  display: flex;
  gap: 14px;
  align-items: center;
}
.tp-btn {
  display: inline-block;
  padding: 14px 20px;
  background: rgb(var(--ink));
  color: rgb(var(--paper));
  font-weight: 600;
  box-shadow: 4px 4px 0 rgb(var(--hi));
  transition:
    transform 0.15s,
    box-shadow 0.15s;
}
.tp-btn:hover {
  transform: translate(-2px, -2px);
  box-shadow: 6px 6px 0 rgb(var(--hi));
}
.tp-btn--sm {
  padding: 7px 12px;
  box-shadow: 3px 3px 0 rgb(var(--hi));
}
.tp-s {
  font-size: 12px;
  color: rgb(var(--red));
  font-weight: 600;
}

.tp-hero {
  display: grid;
  border-bottom: 1px solid rgb(var(--hair));
}
@media (min-width: 1040px) {
  .tp-hero {
    grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  }
  .tp-scope {
    border-left: 1px solid rgb(var(--hair));
  }
}
.tp-title,
.tp-scope {
  padding: clamp(28px, 5vw, 64px) clamp(16px, 3vw, 40px);
  min-width: 0;
}
.tp h1 {
  font-size: clamp(3rem, 7vw, 6.4rem);
  line-height: 0.92;
  margin: 18px 0 22px;
  animation: tp-type 0.9s steps(18) both;
}
.tp-lede {
  max-width: 46ch;
  line-height: 1.7;
  margin-bottom: 28px;
}
.tp-scope {
  margin: 0;
  background: rgb(250 250 246);
}
.tp-scope figcaption {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: rgb(var(--mid));
  margin-bottom: 10px;
}
.tp-svg {
  width: 100%;
  height: 260px;
  cursor: ew-resize;
  touch-action: none;
  border: 1px solid rgb(var(--hair));
  background: white;
}
.tp-grid line {
  stroke: rgb(var(--ink) / 0.08);
  vector-effect: non-scaling-stroke;
}
.tp-pw,
.tp-hr {
  fill: none;
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}
.tp-pw {
  stroke: rgb(var(--ink));
}
.tp-hr {
  stroke: rgb(var(--red));
}
.tp-cursor {
  stroke: rgb(var(--ink));
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  filter: drop-shadow(0 0 0 rgb(var(--hi)));
}
.tp-read {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border: 1px solid rgb(var(--hair));
  border-top: 0;
}
.tp-read div {
  padding: 10px 12px;
}
.tp-read div + div {
  border-left: 1px solid rgb(var(--hair));
}
.tp-read small {
  display: block;
  font-size: 11px;
  color: rgb(var(--mid));
  text-transform: uppercase;
}
.tp-read b {
  font-size: clamp(1.6rem, 3.4vw, 2.6rem);
  font-variant-numeric: tabular-nums;
}
.tp-read i {
  font-style: normal;
  font-size: 0.45em;
  margin-left: 4px;
  color: rgb(var(--mid));
}
.tp-note {
  margin-top: 12px;
  padding: 8px 10px;
  background: rgb(var(--hi));
  font-size: 13px;
}

.tp-sec {
  display: grid;
  gap: 32px;
  padding: clamp(48px, 8vw, 100px) clamp(16px, 3vw, 40px);
  border-bottom: 1px solid rgb(var(--hair));
}
@media (min-width: 1040px) {
  .tp-sec:not(.tp-spec) {
    grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
  }
}
.tp h2 {
  font-size: clamp(2.4rem, 5vw, 4.4rem);
  line-height: 0.95;
  margin: 12px 0 16px;
}
.tp-side p:not(.tp-s) {
  line-height: 1.7;
  max-width: 44ch;
}
.tp-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0;
  margin-top: 22px;
  border: 1px solid rgb(var(--hair));
  width: fit-content;
}
.tp-tabs button {
  padding: 9px 14px;
}
.tp-tabs button + button {
  border-left: 1px solid rgb(var(--hair));
}
.tp-tabs button.on {
  background: rgb(var(--ink));
  color: rgb(var(--hi));
}
.tp-term {
  min-width: 0;
  background: rgb(18 18 16);
  color: rgb(230 230 220);
  border: 1px solid rgb(var(--hair));
  box-shadow: 8px 8px 0 rgb(var(--hi));
}
.tp-term-bar {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 10px 12px;
  border-bottom: 1px solid rgb(255 255 255 / 0.1);
  font-size: 12px;
  color: rgb(160 160 150);
}
.tp-term-bar i {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: rgb(255 255 255 / 0.18);
}
.tp-term-bar span {
  margin-left: 8px;
}
.tp-cmd,
.tp-diff {
  margin: 0;
  padding: 12px 16px 0;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.75;
  white-space: pre;
  overflow-x: auto;
}
.tp-cmd span {
  color: rgb(var(--hi));
}
.tp-caret {
  display: inline-block;
  width: 8px;
  height: 15px;
  vertical-align: -2px;
  background: rgb(var(--hi));
  animation: tp-blink 1s steps(2) infinite;
}
.tp-diff span {
  display: block;
}
.tp-diff .km {
  background: rgb(var(--red) / 0.22);
  color: rgb(255 170 160);
}
.tp-diff .kp {
  background: rgb(var(--green) / 0.3);
  color: rgb(150 240 180);
}
.tp-diff .kn {
  color: rgb(150 150 140);
}
.tp-row-enter-active {
  transition:
    opacity 0.3s,
    transform 0.3s;
}
.tp-row-enter-from {
  opacity: 0;
  transform: translateX(-10px);
}
.tp-row-leave-active {
  display: none;
}
.tp-check {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  padding: 12px 16px;
  font-size: 12px;
  color: rgb(var(--hi));
  border-top: 1px solid rgb(255 255 255 / 0.1);
  margin-top: 12px;
}
.tp-why {
  padding: 0 16px 16px;
  font-size: 12px;
  color: rgb(160 160 150);
  line-height: 1.7;
}

.tp-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  align-self: start;
}
.tp-table th {
  text-align: left;
  font-weight: 500;
  font-size: 11px;
  text-transform: uppercase;
  color: rgb(var(--mid));
  padding: 8px 10px 8px 0;
  border-bottom: 1px solid rgb(var(--hair));
}
.tp-table td {
  padding: 12px 10px 12px 0;
  border-bottom: 1px solid rgb(var(--ink) / 0.15);
}
.tp-table tr.flag td {
  background: rgb(var(--hi) / 0.55);
}
.tp-table tr.flag td:first-child::before {
  content: '▲ ';
  color: rgb(var(--red));
}
.tp-spark {
  width: 120px;
  height: 26px;
  display: block;
}
.tp-spark polyline {
  fill: none;
  stroke: rgb(var(--ink));
  stroke-width: 1.4;
}
@media (max-width: 640px) {
  .tp-table th:nth-child(5),
  .tp-table td:nth-child(5) {
    display: none;
  }
}
.tp-spec dl {
  display: grid;
  border-top: 1px solid rgb(var(--hair));
}
.tp-spec dl div {
  display: grid;
  gap: 4px;
  padding: 14px 0;
  border-bottom: 1px solid rgb(var(--ink) / 0.15);
}
@media (min-width: 760px) {
  .tp-spec dl div {
    grid-template-columns: 200px 1fr;
  }
}
.tp-spec dt {
  font-weight: 600;
  text-transform: uppercase;
  font-size: 12px;
}
.tp-end {
  padding: clamp(80px, 12vw, 150px) clamp(16px, 3vw, 40px);
}
.tp-end h2 {
  font-size: clamp(3rem, 8vw, 7rem);
  margin-bottom: 30px;
}
.tp-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 16px clamp(16px, 3vw, 40px);
  border-top: 1px solid rgb(var(--hair));
  font-size: 12px;
}
.tp-foot nav {
  display: flex;
  gap: 18px;
}
@keyframes tp-blink {
  50% {
    opacity: 0;
  }
}
@keyframes tp-type {
  from {
    clip-path: inset(0 100% 0 0);
  }
  to {
    clip-path: inset(0 0 0 0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .tp *,
  .tp *::before {
    animation: none !important;
    transition: none !important;
  }
}
</style>
