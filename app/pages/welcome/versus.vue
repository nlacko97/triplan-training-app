<script setup lang="ts">
/**
 * Landing design "Versus" (before/after wipes, generalist). Five honest
 * comparisons, each a frame you wipe across with a handle: on the left what
 * training usually looks like (a generic watch score, a PDF plan scribbled
 * over, a summary line, napkin race maths, a feed that shows your heart
 * rate), on the right the same moment in TriPlan as live app screens. Each
 * handle sweeps once when it scrolls in, so you know it moves.
 */
import { APP_DARK } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Versus · Training, before and after',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Red+Hat+Display:ital,wght@0,500;0,900;1,900&family=Caveat:wght@600&display=swap' },
  ],
})

const ROWS = [
  { id: 'morning', k: 'The morning', before: 'A number, then you decide.', after: 'A decision, with the numbers behind it.', p: 'HRV against your own 60-day normal, sleep, Body Battery and form. When they sag, today’s hard session swaps for an easy one, and you say yes.' },
  { id: 'week', k: 'The week', before: 'A PDF that broke on Tuesday.', after: 'A week that moves with you.', p: 'Say what changed. The coach redrafts the week by a good coach’s rules and shows you the diff. Sunday evenings it drafts the next one on its own.' },
  { id: 'session', k: 'The session', before: 'Averages.', after: 'Every rep, against its target.', p: 'Reps found automatically, each one checked against the plan. Heart-rate drift, time in zone, and two lines from the coach.' },
  { id: 'race', k: 'Race day', before: 'Napkin maths.', after: 'A plan for every climb.', p: 'Upload the course. Power targets by segment, predicted splits, an hourly fuel plan, and predictions checked against your past races.' },
  { id: 'friends', k: 'Friends', before: 'Everyone sees everything.', after: 'They see the session. Not your body.', p: 'Sessions, reactions, shared workouts at each person’s own pace. Never your heart rate, HRV, sleep, map or plan.' },
] as const

const pos = ref<Record<string, number>>(Object.fromEntries(ROWS.map((r) => [r.id, 50])))
const swept = new Set<string>()
function sweep(id: string) {
  if (swept.has(id) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  swept.add(id)
  const t0 = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, (now - t0) / 1800)
    const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
    pos.value[id] = 85 - Math.sin(e * Math.PI) * 15 - e * 35
    if (t < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}
const strained = ref(true)
</script>

<template>
  <div class="vs" :style="APP_DARK">
    <header class="vs-bar">
      <NuxtLink to="/welcome" class="vs-logo"><b>vs</b>Versus</NuxtLink>
      <nav>
        <NuxtLink to="/welcome/features">Features</NuxtLink>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="vs-btn vs-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="vs-hero">
      <h1><span class="old">Training,<br />as usual.</span><span class="new">Training,<br /><em>coached.</em></span></h1>
      <p class="vs-lede">Same athlete, same week, same watch. On the left, how it usually goes. On the right, the same moment in TriPlan. Drag the line.</p>
      <NuxtLink to="/register" class="vs-btn">Request access</NuxtLink>
    </section>

    <section v-for="(r, n) in ROWS" :key="r.id" class="vs-row">
      <LandingReveal class="vs-row-h">
        <p class="vs-k"><b>{{ String(n + 1).padStart(2, '0') }}</b>{{ r.k }}</p>
        <div class="vs-pair">
          <h2 class="b">{{ r.before }}</h2>
          <h2 class="a">{{ r.after }}</h2>
        </div>
        <p class="vs-p">{{ r.p }}</p>
      </LandingReveal>

      <LandingReveal class="vs-cmp" :threshold="0.4" :style="{ '--x': `${pos[r.id]}%` }" @shown="sweep(r.id)">
        <!-- after: the app -->
        <div class="vs-after" :class="r.id">
          <template v-if="r.id === 'morning'">
            <div class="vs-ring"><LandingAppRing :strained="strained" :size="170" /><button @click="strained = !strained">{{ strained ? 'Show a good night' : 'Show a rough night' }}</button></div>
            <LandingAppToday :strained="strained" />
          </template>
          <template v-else-if="r.id === 'week'">
            <LandingAppWeek event="travel" ghosts :rows-below="560" />
            <LandingAppProposal :ask="false" />
          </template>
          <template v-else-if="r.id === 'session'">
            <LandingAppTelemetry />
            <LandingAppPlanActual />
          </template>
          <template v-else-if="r.id === 'race'">
            <LandingAppRacePlan />
          </template>
          <template v-else>
            <LandingAppFriends :count="2" />
            <LandingAppShared />
          </template>
        </div>

        <!-- before: how it usually goes -->
        <div class="vs-before" :class="r.id" aria-hidden="true">
          <template v-if="r.id === 'morning'">
            <div class="m-watch"><small>Recovery</small><b>72%</b><span>Suggested workout</span><em>Base · 45:00</em></div>
            <p class="hand">…but I slept 5 hours? Do I still do the intervals?</p>
          </template>
          <template v-else-if="r.id === 'week'">
            <div class="m-pdf">
              <p class="t">Week 9 · Build 2 · page 14</p>
              <div class="g">
                <span v-for="d in ['Mon Swim 2.5k', 'Tue Run 3×1k', 'Wed Bike 90′', 'Thu Run tempo', 'Fri Swim 3k', 'Sat Bike 3h', 'Sun Run 1h45']" :key="d">{{ d }}</span>
              </div>
              <i class="x x1" /><i class="x x2" /><i class="x x3" />
              <p class="hand h1">away Tue–Thu!!</p>
              <p class="hand h2">move to Fri?? then 2 hard days…</p>
            </div>
          </template>
          <template v-else-if="r.id === 'session'">
            <div class="m-sum">
              <p class="t">Morning Run</p>
              <div class="s"><span><small>Time</small>1:00:12</span><span><small>Avg pace</small>5:21 /km</span><span><small>Avg HR</small>151</span></div>
              <svg viewBox="0 0 400 90" preserveAspectRatio="none"><polyline points="0,60 30,55 60,58 90,40 120,62 150,38 180,60 210,36 240,61 270,50 300,55 330,57 360,60 400,62" /></svg>
              <p class="hand">so… did the reps work?</p>
            </div>
          </template>
          <template v-else-if="r.id === 'race'">
            <div class="m-napkin">
              <p class="hand">bike 90k @ ~32 km/h = 2:50?<br />run 1:45 if legs ok<br />gels: 1 every 30 min (?)<br />climb at km 28 — don’t blow up</p>
              <p class="hand big">sub 5:30 ??</p>
            </div>
          </template>
          <template v-else>
            <div class="m-feed">
              <div v-for="k in 2" :key="k" class="it">
                <p class="t">{{ k === 1 ? 'Maya · Long run' : 'Andrei · Hill repeats' }}</p>
                <div class="map" />
                <div class="s"><span>18.2 km</span><span class="red">Avg HR 162</span><span class="red">Max HR 184</span></div>
              </div>
              <p class="hand">…and they can see my route from home.</p>
            </div>
          </template>
        </div>

        <span class="vs-lab l">As usual</span>
        <span class="vs-lab r">With TriPlan</span>
        <div class="vs-handle"><i /></div>
        <input v-model.number="pos[r.id]" class="vs-range" type="range" min="0" max="100" step="0.5" :aria-label="`Compare ${r.k}: before and after`" />
      </LandingReveal>
    </section>

    <section class="vs-end">
      <h2><span class="old">As usual.</span> <span class="new">Or <em>coached.</em></span></h2>
      <NuxtLink to="/register" class="vs-btn">Request access</NuxtLink>
      <small>Free in beta · Garmin or intervals.icu · run, ride, tri</small>
    </section>

    <footer class="vs-foot">
      <span>Versus · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.vs {
  --disp: 'Red Hat Display', 'Sora', sans-serif;
  --hand: 'Caveat', cursive;
  --hi: #7cf29a;
  --paper: #d9d6cf;
  min-height: 100vh;
  background: #0d0e0d;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.vs-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px clamp(16px, 3vw, 40px);
}
.vs-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--disp);
  font-weight: 900;
  font-size: 22px;
}
.vs-logo b {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: linear-gradient(90deg, var(--paper) 50%, var(--hi) 50%);
  color: #0d0e0d;
  font-size: 13px;
  font-style: italic;
}
.vs-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.vs-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--hi);
  color: #06200f;
  font-weight: 700;
  font-size: 15px;
  transition: transform 0.2s;
}
.vs-btn:hover {
  transform: translateY(-2px);
}
.vs-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 900;
  letter-spacing: -0.03em;
  line-height: 0.95;
}
em {
  font-style: italic;
  color: var(--hi);
}
.old {
  color: #6d6b66;
  text-decoration: line-through;
  text-decoration-thickness: 0.06em;
  text-decoration-color: #b2453b;
}
.vs-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  max-width: 1200px;
  margin: 0 auto;
  padding: 70px clamp(16px, 3vw, 40px) 40px;
  text-align: center;
}
.vs-hero h1 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4vw;
  margin: 0 0 30px;
  font-size: clamp(42px, 7vw, 110px);
}
.vs-hero h1 .old {
  text-align: right;
}
.vs-hero h1 .new {
  text-align: left;
}
.vs-lede {
  max-width: 560px;
  margin: 0 0 28px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}

/* ── rows ── */
.vs-row {
  max-width: 1240px;
  margin: 0 auto;
  padding: 120px clamp(16px, 3vw, 40px) 0;
}
.vs-k {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.vs-k b {
  font-family: var(--disp);
  font-size: 22px;
  color: var(--hi);
}
.vs-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 30px;
  margin: 14px 0;
}
.vs-pair h2 {
  margin: 0;
  font-size: clamp(30px, 3.8vw, 56px);
}
.vs-pair .b {
  color: #6d6b66;
}
.vs-pair .a {
  color: var(--ap-ink);
}
.vs-p {
  max-width: 620px;
  margin-left: calc(50% + 15px);
  font-size: 15px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.vs-cmp {
  position: relative;
  height: 560px;
  margin-top: 30px;
  border-radius: 26px;
  overflow: hidden;
  border: 1px solid #262824;
  user-select: none;
}
.vs-after,
.vs-before {
  position: absolute;
  inset: 0;
  display: flex;
  gap: 16px;
  align-items: center;
  justify-content: center;
  padding: 40px clamp(20px, 4vw, 56px);
}
.vs-after {
  z-index: 1;
  isolation: isolate;
  background:
    radial-gradient(60% 70% at 70% 30%, rgba(124, 242, 154, 0.09), transparent 70%),
    #121412;
}
.vs-after > * {
  flex: 1;
  min-width: 0;
}
.vs-after.week,
.vs-after.session {
  flex-direction: column;
  align-items: stretch;
}
.vs-after.week > *,
.vs-after.session > * {
  flex: none;
}
.vs-after.week > :last-child {
  max-width: 460px;
  align-self: flex-end;
}
.vs-after.race > * {
  max-width: 760px;
}
.vs-after.friends > * {
  max-width: 440px;
}
.vs-ring {
  flex: none !important;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.vs-ring button {
  font-size: 12px;
  color: var(--ap-mute);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.vs-before {
  z-index: 2;
  clip-path: inset(0 calc(100% - var(--x)) 0 0);
  background:
    repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.035) 0 1px, transparent 1px 26px),
    var(--paper);
  color: #2c2b28;
  filter: saturate(0);
}
.hand {
  font-family: var(--hand);
  font-size: 26px;
  line-height: 1.2;
  color: #b2453b;
}
.m-watch {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 260px;
  height: 260px;
  border-radius: 50%;
  background: #1e1e1e;
  color: #ddd;
  box-shadow: 0 0 0 12px #3a3a3a;
}
.m-watch small,
.m-watch span {
  font-size: 12px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #999;
}
.m-watch b {
  margin: 4px 0 14px;
  font-family: var(--disp);
  font-size: 64px;
  line-height: 1;
}
.m-watch em {
  color: #ddd;
  font-style: normal;
  font-size: 18px;
}
.vs-before.morning .hand {
  max-width: 280px;
  margin-left: 40px;
  transform: rotate(-4deg);
}
.m-pdf {
  position: relative;
  width: min(760px, 100%);
  padding: 28px;
  background: #f1efe9;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.18);
  transform: rotate(-1.2deg);
}
.m-pdf .t {
  margin: 0 0 14px;
  font-family: Georgia, serif;
  font-size: 15px;
  color: #555;
}
.m-pdf .g {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  border: 1px solid #aaa;
}
.m-pdf .g span {
  min-height: 120px;
  padding: 8px;
  border-right: 1px solid #ccc;
  font-family: Georgia, serif;
  font-size: 13px;
  line-height: 1.4;
}
.m-pdf .x {
  position: absolute;
  height: 3px;
  background: #b2453b;
  border-radius: 2px;
}
.x1 {
  top: 110px;
  left: 16%;
  width: 34%;
  transform: rotate(-8deg);
}
.x2 {
  top: 140px;
  left: 18%;
  width: 30%;
  transform: rotate(6deg);
}
.x3 {
  top: 125px;
  left: 56%;
  width: 14%;
  transform: rotate(-3deg);
}
.m-pdf .h1 {
  position: absolute;
  top: -26px;
  left: 26%;
  margin: 0;
  transform: rotate(-3deg);
}
.m-pdf .h2 {
  position: absolute;
  bottom: -46px;
  right: 6%;
  margin: 0;
  transform: rotate(2deg);
}
.m-sum {
  width: min(560px, 100%);
  padding: 24px;
  border-radius: 14px;
  background: #f4f3ef;
}
.m-sum .t {
  margin: 0 0 12px;
  font-weight: 700;
  font-size: 18px;
}
.m-sum .s {
  display: flex;
  gap: 24px;
}
.m-sum .s span {
  font-size: 20px;
  font-weight: 700;
}
.m-sum small {
  display: block;
  font-size: 11px;
  font-weight: 400;
  color: #777;
}
.m-sum svg {
  width: 100%;
  height: 90px;
  margin: 16px 0 6px;
}
.m-sum polyline {
  fill: none;
  stroke: #888;
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
}
.m-napkin {
  width: min(520px, 100%);
  padding: 30px 36px;
  background: #fbfaf7;
  border-radius: 4px 30px 6px 24px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.15);
  transform: rotate(2deg);
}
.m-napkin .hand {
  margin: 0;
  color: #34332f;
  font-size: 28px;
}
.m-napkin .big {
  margin-top: 14px;
  color: #b2453b;
  font-size: 40px;
}
.m-feed {
  width: min(460px, 100%);
}
.m-feed .it {
  margin-bottom: 12px;
  padding: 14px;
  border-radius: 12px;
  background: #f4f3ef;
}
.m-feed .t {
  margin: 0 0 8px;
  font-weight: 700;
}
.m-feed .map {
  height: 80px;
  border-radius: 8px;
  background:
    linear-gradient(115deg, transparent 45%, #777 46% 48%, transparent 49%),
    repeating-linear-gradient(0deg, #ddd 0 1px, transparent 1px 16px),
    repeating-linear-gradient(90deg, #ddd 0 1px, transparent 1px 16px),
    #ecebe6;
}
.m-feed .s {
  display: flex;
  gap: 14px;
  margin-top: 8px;
  font-size: 13px;
}
.m-feed .red {
  font-weight: 700;
  text-decoration: underline wavy #b2453b;
}
.m-feed .hand {
  margin: 4px 0 0;
}
.vs-lab {
  position: absolute;
  top: 16px;
  z-index: 3;
  padding: 5px 12px;
  border-radius: 99px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  pointer-events: none;
}
.vs-lab.l {
  left: 16px;
  background: #2c2b28;
  color: var(--paper);
  opacity: calc(var(--x) / 30%);
}
.vs-lab.r {
  right: 16px;
  background: var(--hi);
  color: #06200f;
}
.vs-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  left: var(--x);
  z-index: 3;
  width: 3px;
  margin-left: -1.5px;
  background: #fff;
  box-shadow: 0 0 20px rgba(0, 0, 0, 0.6);
  pointer-events: none;
}
.vs-handle i {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 46px;
  height: 46px;
  margin: -23px 0 0 -23px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
}
.vs-handle i::before,
.vs-handle i::after {
  content: '';
  position: absolute;
  top: 17px;
  border: 6px solid transparent;
}
.vs-handle i::before {
  left: 6px;
  border-right-color: #0d0e0d;
}
.vs-handle i::after {
  right: 6px;
  border-left-color: #0d0e0d;
}
/* the range input sits on top, invisible, and owns the dragging */
.vs-range {
  position: absolute;
  inset: 0;
  z-index: 4;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: ew-resize;
  -webkit-appearance: none;
  appearance: none;
  pointer-events: none;
}
.vs-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 60px;
  height: 560px;
  pointer-events: auto;
  cursor: ew-resize;
}
.vs-range::-moz-range-thumb {
  width: 60px;
  height: 560px;
  border: 0;
  pointer-events: auto;
  cursor: ew-resize;
}
.vs-range:focus-visible + * {
  outline: 2px solid var(--hi);
}

.vs-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 24px;
  padding: 170px 16px 140px;
  text-align: center;
}
.vs-end h2 {
  font-size: clamp(44px, 7vw, 108px);
}
.vs-end small {
  font-size: 13px;
  color: var(--ap-mute);
}
.vs-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 3vw, 40px);
  border-top: 1px solid #222420;
  font-size: 12px;
  color: var(--ap-mute);
}
.vs-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 900px) {
  .vs-pair {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
  .vs-p {
    margin-left: 0;
  }
  .vs-cmp {
    height: auto;
    min-height: 640px;
  }
  .vs-after {
    position: relative;
    flex-direction: column;
    align-items: stretch;
    min-height: 640px;
    padding: 56px 16px 24px;
  }
  .vs-after > * {
    flex: none;
  }
  .vs-ring {
    align-self: center;
  }
  .vs-before {
    padding: 56px 16px 24px;
    flex-direction: column;
  }
  .m-pdf .g {
    grid-template-columns: repeat(2, 1fr);
  }
  .m-pdf .g span {
    min-height: 54px;
  }
  .vs-before.morning .hand {
    margin: 30px 0 0;
  }
}
@media (max-width: 560px) {
  .vs-bar nav a:not(.vs-btn) {
    display: none;
  }
  .vs-hero h1 {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
  }
  .vs-hero h1 .old,
  .vs-hero h1 .new {
    text-align: center;
  }
}
</style>
