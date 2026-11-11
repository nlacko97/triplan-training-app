<script setup lang="ts">
/**
 * Landing design "Sandbox" (hardware mixing desk, generalist). No story to
 * scroll through: the page is a control desk. You set the inputs (sport,
 * last night's sleep, HRV against baseline, what life throws at the week)
 * and the app's real screens respond live: readiness, today's session, the
 * week board with its diff, the coach's reply, the watch. A second desk runs
 * the race what-if; a third replays a session (plan vs actual, ghost, how it
 * felt).
 */
import { DEMO_MODES, weekChanges, type DemoEvent, type DemoMode } from '~/utils/landing-demo'
import { APP_DARK } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Sandbox · Break your week. Watch it fix itself.',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600;700&display=swap' },
  ],
})

const mode = ref<DemoMode>('tri')
const sleep = ref(7.8)
const hrv = ref(2)
const life = ref<'none' | 'travel' | 'busy'>('none')

const strained = computed(() => sleep.value < 6.3 || hrv.value < -8)
const score = computed(() => Math.round(Math.min(96, Math.max(14, 62 + (sleep.value - 6.5) * 11 + hrv.value * 1.3))))
const event = computed<DemoEvent['key']>(() => (life.value !== 'none' ? life.value : strained.value ? 'lowhrv' : 'planned'))
const changes = computed(() => weekChanges(mode.value, event.value))
const hm = (h: number) => `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, '0')}`

/* LED meter segments */
const leds = (v: number, n = 12) => Array.from({ length: n }, (_, i) => i < Math.round(v * n))
const sleepLeds = computed(() => leds((sleep.value - 4) / 5))
const hrvLeds = computed(() => leds((hrv.value + 25) / 40))

const PRESETS = {
  good: { sleep: 7.8, hrv: 2, life: 'none' },
  rough: { sleep: 5.4, hrv: -14, life: 'none' },
  trip: { sleep: 7.1, hrv: -3, life: 'travel' },
} as const
function preset(p: keyof typeof PRESETS) {
  sleep.value = PRESETS[p].sleep
  hrv.value = PRESETS[p].hrv
  life.value = PRESETS[p].life
}
const watts = ref(185)
</script>

<template>
  <div class="sb" :style="APP_DARK">
    <header class="sb-bar">
      <NuxtLink to="/welcome" class="sb-logo"><i /><i /><i />Sandbox</NuxtLink>
      <nav>
        <NuxtLink to="/welcome/features">Features</NuxtLink>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="sb-btn sb-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="sb-hero">
      <p class="sb-tape">Try it · nothing to install</p>
      <h1>Break your week.<br /><span>Watch it fix itself.</span></h1>
      <p class="sb-lede">This page is a sandbox. Move the faders: a bad night, a work trip, a crunched Thursday. The screens on the right are TriPlan’s, reacting the way the app does for real, with the same rules a good coach uses.</p>
      <div class="sb-presets">
        <span>Presets</span>
        <button @click="preset('good')">Good morning</button>
        <button @click="preset('rough')">Rough night</button>
        <button @click="preset('trip')">Work trip</button>
      </div>
    </section>

    <section class="sb-desk">
      <aside class="sb-ctrl">
        <i class="screw tl" /><i class="screw tr" /><i class="screw bl" /><i class="screw br" />
        <p class="sb-tape sm">Inputs</p>

        <div class="sb-group">
          <label>Sport</label>
          <div class="sb-seg">
            <button v-for="m in DEMO_MODES" :key="m.key" :class="{ on: mode === m.key }" @click="mode = m.key">{{ m.label }}</button>
          </div>
        </div>

        <div class="sb-group">
          <label for="sb-sleep">Last night’s sleep <b>{{ hm(sleep) }}</b></label>
          <input id="sb-sleep" v-model.number="sleep" type="range" min="4" max="9" step="0.1" />
          <div class="led"><i v-for="(on, k) in sleepLeds" :key="k" :class="{ on, low: k < 4 }" /></div>
        </div>

        <div class="sb-group">
          <label for="sb-hrv">HRV vs your 60-day normal <b>{{ hrv > 0 ? '+' : '' }}{{ hrv }}%</b></label>
          <input id="sb-hrv" v-model.number="hrv" type="range" min="-25" max="15" step="1" />
          <div class="led"><i v-for="(on, k) in hrvLeds" :key="k" :class="{ on, low: k < 5 }" /></div>
        </div>

        <div class="sb-group">
          <label>This week, life says</label>
          <div class="sb-switches">
            <button :class="{ on: life === 'none' }" @click="life = 'none'"><i />Nothing new</button>
            <button :class="{ on: life === 'travel' }" @click="life = 'travel'"><i />Away Tue–Thu</button>
            <button :class="{ on: life === 'busy' }" @click="life = 'busy'"><i />Thursday crunch</button>
          </div>
        </div>

        <div class="sb-read">
          <span>Readiness</span>
          <b :class="{ warn: strained }">{{ score }}</b>
          <em :class="{ warn: strained }">{{ strained ? 'Soften today' : 'Go as planned' }}</em>
        </div>
      </aside>

      <div class="sb-out">
        <div class="sb-out-row">
          <LandingAppToday :mode="mode" :strained="strained" class="sb-today" />
          <div class="sb-watch"><LandingAppWatch :mode="mode" :strained="strained" :size="200" :speed="60" /></div>
        </div>
        <LandingAppWeek :mode="mode" :event="event" ghosts :rows-below="560" />
        <div class="sb-out-row">
          <LandingAppChat :mode="mode" :event="event" class="sb-chat" />
          <div class="sb-diff">
            <p class="sb-tape sm">What changed</p>
            <TransitionGroup name="sb-ln" tag="ul">
              <li v-for="c in changes" :key="c">{{ c }}</li>
              <li v-if="!changes.length" key="none" class="none">Nothing. The week runs as drafted.</li>
            </TransitionGroup>
            <p class="rule">Checked against: no hard days back to back · weekly load cap · quality first, volume second</p>
          </div>
        </div>
      </div>
    </section>

    <section class="sb-sec">
      <div class="sb-sec-h">
        <p class="sb-tape">Desk 2 · race day</p>
        <h2>Play with race day <span>before you race it.</span></h2>
        <p>Upload the course, set a power. TriPlan paces it climb by climb, predicts every split, warns when the bike will cost you the run, and writes the fuel plan hour by hour. Its predictions are checked against your past races.</p>
      </div>
      <LandingAppRacePlan v-model:watts="watts" class="sb-race" />
    </section>

    <section class="sb-sec">
      <div class="sb-sec-h">
        <p class="sb-tape">Desk 3 · after</p>
        <h2>Then see what <span>actually happened.</span></h2>
        <p>Every lap against its target. A ghost of the last time you ran the same loop. And a place to say how it felt, which the coach reads before planning the next one.</p>
      </div>
      <div class="sb-after">
        <LandingAppPlanActual />
        <LandingAppGhost />
        <LandingAppDebrief />
      </div>
    </section>

    <section class="sb-end">
      <h2>Now try it <span>with your own week.</span></h2>
      <NuxtLink to="/register" class="sb-btn">Request access</NuxtLink>
      <small>Free in beta · Garmin or intervals.icu · run, ride, tri</small>
    </section>

    <footer class="sb-foot">
      <span>Sandbox · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.sb {
  --disp: 'Chakra Petch', 'Sora', sans-serif;
  --led: #ff8a1f;
  --ok: #4fe08a;
  min-height: 100vh;
  background:
    repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.012) 0 2px, transparent 2px 4px),
    #141517;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.sb-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px clamp(16px, 3vw, 40px);
}
.sb-logo {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--disp);
  font-weight: 700;
  font-size: 22px;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}
.sb-logo i {
  width: 4px;
  height: 18px;
  border-radius: 2px;
  background: var(--led);
  box-shadow: 0 0 10px var(--led);
}
.sb-logo i:nth-child(2) {
  height: 12px;
}
.sb-logo i:nth-child(3) {
  height: 7px;
  margin-right: 8px;
}
.sb-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.sb-btn {
  display: inline-flex;
  padding: 14px 24px;
  border-radius: 8px;
  background: linear-gradient(#ff9a3a, #ff7a10);
  color: #1d0e00;
  font-family: var(--disp);
  font-weight: 700;
  font-size: 15px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.4) inset,
    0 4px 0 #9a4300,
    0 10px 30px -10px var(--led);
  transition:
    transform 0.1s,
    box-shadow 0.1s;
}
.sb-btn:active {
  transform: translateY(3px);
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.4) inset,
    0 1px 0 #9a4300;
}
.sb-btn--sm {
  padding: 8px 14px;
  font-size: 12px;
}
.sb-tape {
  display: inline-block;
  margin: 0;
  padding: 4px 10px;
  border-radius: 2px;
  background: #e8e2cf;
  color: #1a1a1a;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  transform: rotate(-1deg);
}
.sb-tape.sm {
  font-size: 10px;
  padding: 3px 8px;
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 700;
  line-height: 0.95;
  letter-spacing: -0.01em;
  text-transform: uppercase;
}
h1 span,
h2 span {
  color: var(--led);
  text-shadow: 0 0 30px rgba(255, 138, 31, 0.35);
}
.sb-hero {
  max-width: 1360px;
  margin: 0 auto;
  padding: 50px clamp(16px, 3vw, 40px) 34px;
}
h1 {
  margin: 18px 0 18px;
  font-size: clamp(46px, 7vw, 104px);
}
.sb-lede {
  max-width: 640px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.sb-presets {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 24px;
}
.sb-presets span {
  margin-right: 6px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.sb-presets button {
  padding: 8px 14px;
  border-radius: 6px;
  background: linear-gradient(#2a2c30, #202225);
  border: 1px solid #36383d;
  box-shadow: 0 2px 0 #0b0c0d;
  font-size: 13px;
  color: var(--ap-ink);
}
.sb-presets button:active {
  transform: translateY(2px);
  box-shadow: none;
}

/* ── the desk ── */
.sb-desk {
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  gap: 18px;
  max-width: 1360px;
  margin: 0 auto;
  padding: 0 clamp(16px, 3vw, 40px);
  align-items: start;
}
.sb-ctrl {
  position: sticky;
  top: 16px;
  display: flex;
  flex-direction: column;
  gap: 22px;
  padding: 26px 22px;
  border-radius: 14px;
  background: linear-gradient(160deg, #26282c, #1c1d20);
  border: 1px solid #34363b;
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.06) inset,
    0 30px 60px -30px rgba(0, 0, 0, 0.8);
}
.screw {
  position: absolute;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #77797f, #2c2e32);
}
.screw::after {
  content: '';
  position: absolute;
  left: 1px;
  right: 1px;
  top: 4px;
  height: 1px;
  background: #1a1b1d;
  transform: rotate(35deg);
}
.tl {
  top: 8px;
  left: 8px;
}
.tr {
  top: 8px;
  right: 8px;
}
.bl {
  bottom: 8px;
  left: 8px;
}
.br {
  bottom: 8px;
  right: 8px;
}
.sb-ctrl > .sb-tape {
  align-self: flex-start;
}
.sb-group label {
  display: flex;
  justify-content: space-between;
  margin-bottom: 10px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.sb-group label b {
  color: var(--ap-ink);
  font-weight: 600;
}
input[type='range'] {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 8px;
  border-radius: 4px;
  background: #0d0e0f;
  box-shadow: 0 1px 0 rgba(255, 255, 255, 0.06);
}
input[type='range']::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 26px;
  height: 34px;
  border-radius: 5px;
  background: repeating-linear-gradient(0deg, #6b6e74 0 2px, #4a4c51 2px 4px);
  border: 1px solid #8a8d93;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.6);
  cursor: grab;
}
input[type='range']::-moz-range-thumb {
  width: 26px;
  height: 34px;
  border-radius: 5px;
  background: #5b5e64;
  border: 1px solid #8a8d93;
  cursor: grab;
}
.led {
  display: grid;
  grid-template-columns: repeat(12, 1fr);
  gap: 3px;
  margin-top: 10px;
}
.led i {
  height: 6px;
  border-radius: 1px;
  background: #2b2d30;
  transition: background 0.2s;
}
.led i.on {
  background: var(--ok);
  box-shadow: 0 0 6px var(--ok);
}
.led i.on.low {
  background: var(--led);
  box-shadow: 0 0 6px var(--led);
}
.sb-seg {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding: 4px;
  border-radius: 8px;
  background: #0d0e0f;
}
.sb-seg button {
  padding: 8px 0;
  border-radius: 5px;
  font-size: 12px;
  color: var(--ap-mute);
}
.sb-seg button.on {
  background: linear-gradient(#3a3d42, #2c2e32);
  color: var(--ap-ink);
  box-shadow: 0 1px 0 rgba(255, 255, 255, 0.08) inset;
}
.sb-switches {
  display: grid;
  gap: 6px;
}
.sb-switches button {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 8px;
  background: #1a1b1e;
  border: 1px solid #2f3135;
  font-size: 13px;
  color: var(--ap-ink2);
  text-align: left;
}
.sb-switches i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #3a3c40;
  transition: all 0.2s;
}
.sb-switches button.on {
  color: var(--ap-ink);
  border-color: #4a4c51;
}
.sb-switches button.on i {
  background: var(--led);
  box-shadow: 0 0 8px var(--led);
}
.sb-read {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: baseline;
  gap: 2px 10px;
  padding: 14px 16px;
  border-radius: 8px;
  background: #0a0b0b;
  border: 1px solid #2a2c2f;
}
.sb-read span {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.sb-read b {
  grid-row: span 2;
  font-family: var(--disp);
  font-size: 48px;
  line-height: 1;
  color: var(--ok);
  text-shadow: 0 0 20px rgba(79, 224, 138, 0.4);
  font-variant-numeric: tabular-nums;
}
.sb-read em {
  font-style: normal;
  font-size: 14px;
  color: var(--ok);
}
.sb-read .warn {
  color: var(--led);
  text-shadow: 0 0 20px rgba(255, 138, 31, 0.4);
}
.sb-out {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.sb-out-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 14px;
  align-items: stretch;
}
.sb-watch {
  display: grid;
  place-items: center;
  padding: 16px;
  border-radius: 22px;
  background: radial-gradient(70% 60% at 50% 50%, rgba(255, 138, 31, 0.1), transparent), #1a1b1e;
  border: 1px solid var(--ap-line);
}
.sb-out-row:last-child {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}
.sb-diff {
  padding: 20px;
  border-radius: 22px;
  background: #101113;
  border: 1px dashed #3a3c40;
}
.sb-diff ul {
  margin: 14px 0;
  padding: 0;
  list-style: none;
}
.sb-diff li {
  position: relative;
  padding: 8px 0 8px 22px;
  border-bottom: 1px solid #222428;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ap-ink);
}
.sb-diff li::before {
  content: '~';
  position: absolute;
  left: 4px;
  color: var(--led);
}
.sb-diff li.none::before {
  content: '=';
  color: var(--ok);
}
.sb-diff .rule {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--ap-mute);
}
.sb-ln-enter-active,
.sb-ln-leave-active {
  transition:
    opacity 0.3s,
    transform 0.3s;
}
.sb-ln-enter-from {
  opacity: 0;
  transform: translateX(-12px);
}
.sb-ln-leave-active {
  position: absolute;
}
.sb-ln-leave-to {
  opacity: 0;
}

.sb-sec {
  display: grid;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
  gap: 40px;
  align-items: start;
  max-width: 1360px;
  margin: 0 auto;
  padding: 130px clamp(16px, 3vw, 40px) 0;
}
.sb-sec-h h2 {
  margin: 16px 0;
  font-size: clamp(36px, 4.4vw, 62px);
}
.sb-sec-h p:last-child {
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.sb-after {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 14px;
}
.sb-after > :last-child {
  grid-column: 1 / -1;
}
.sb-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 22px;
  padding: 170px 16px 140px;
  text-align: center;
}
.sb-end h2 {
  font-size: clamp(40px, 6vw, 88px);
}
.sb-end small {
  font-size: 13px;
  color: var(--ap-mute);
}
.sb-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 3vw, 40px);
  border-top: 1px solid #2a2c30;
  font-size: 12px;
  color: var(--ap-mute);
}
.sb-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 1100px) {
  .sb-desk,
  .sb-sec {
    grid-template-columns: minmax(0, 1fr);
  }
  .sb-ctrl {
    position: sticky;
    top: 0;
    z-index: 5;
    gap: 12px;
    padding: 14px 16px;
    border-radius: 0 0 14px 14px;
  }
  .sb-ctrl > .sb-tape,
  .sb-ctrl .screw,
  .sb-ctrl .led,
  .sb-ctrl .sb-group:first-of-type {
    display: none;
  }
  .sb-group label {
    margin-bottom: 4px;
  }
  .sb-switches {
    grid-template-columns: repeat(3, 1fr);
  }
  .sb-switches button {
    padding: 7px 8px;
    font-size: 11px;
  }
  .sb-read {
    padding: 8px 12px;
  }
  .sb-read b {
    font-size: 30px;
  }
}
@media (max-width: 640px) {
  .sb-bar nav a:not(.sb-btn) {
    display: none;
  }
  .sb-out-row,
  .sb-out-row:last-child,
  .sb-after {
    grid-template-columns: minmax(0, 1fr);
  }
  .sb-switches i {
    display: none;
  }
}
</style>
