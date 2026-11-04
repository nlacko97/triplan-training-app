<script setup lang="ts">
/**
 * Landing design "Crown" (watch-first, AMOLED black). A big watch runs today's
 * workout; its bezel is the week, one arc per day in that day's sport colour.
 * "Send to watch" beams the session across. When life changes the week, the
 * bezel recolours. After the beep: the debrief; overnight: sleep.
 */
import { DEMO_EVENTS, DEMO_MODES, placeWeek, type DemoEvent, type DemoMode } from '~/utils/landing-demo'
import { APP_DARK } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Crown · Your coach, on your wrist',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@500;800;900&display=swap' },
  ],
})

const palette = { ...APP_DARK, '--ap-card': '#0f0f0f', '--ap-line': '#272624', '--ap-bg': '#000' }
const mode = ref<DemoMode>('tri')
const event = ref<DemoEvent['key']>('planned')
const SPORT_HEX: Record<string, string> = { swim: '#68a0c8', bike: '#4ea66e', run: '#ff5442', strength: '#9c988e' }
const bezel = computed(() => {
  const week = placeWeek(mode.value, event.value).filter((s) => !s.dropped)
  const blocked = DEMO_EVENTS.find((e) => e.key === event.value)!.blocked
  return Array.from({ length: 7 }, (_, d) => {
    const day = week.filter((s) => s.d === d).sort((a, b) => b.min - a.min)[0]
    if (blocked.includes(d) && !day) return '#e89238'
    return day ? SPORT_HEX[day.sport]! : '#2a2a2a'
  })
})
const plannedBezel = computed(() => {
  const week = placeWeek(mode.value, 'planned')
  return Array.from({ length: 7 }, (_, d) => {
    const day = week.filter((s) => s.d === d).sort((a, b) => b.min - a.min)[0]
    return day ? SPORT_HEX[day.sport]! : '#2a2a2a'
  })
})

/* send to watch */
const sent = ref(false)
const beaming = ref(false)
function send() {
  if (beaming.value) return
  sent.value = false
  beaming.value = true
  setTimeout(() => {
    beaming.value = false
    sent.value = true
  }, 1200)
}
</script>

<template>
  <div class="cr" :style="palette">
    <header class="cr-bar">
      <NuxtLink to="/welcome" class="cr-logo"><i />CROWN</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="cr-btn cr-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="cr-hero">
      <h1 class="cr-h1 l">Your coach</h1>
      <div class="cr-watch-hero">
        <div class="cr-glow" />
        <LandingAppWatch :mode="mode" :size="400" :bezel="plannedBezel" class="cr-w" />
        <span class="cr-call c1">Targets from your own thresholds</span>
        <span class="cr-call c2">Buzzes at every step</span>
        <span class="cr-call c3">Bezel: this week, by sport</span>
      </div>
      <h1 class="cr-h1 r">on your wrist.</h1>
      <div class="cr-hero-foot">
        <div class="cr-modes" role="group" aria-label="Your sport">
          <button v-for="m in DEMO_MODES" :key="m.key" :class="{ on: mode === m.key }" @click="mode = m.key">{{ m.label }}</button>
        </div>
        <p>An AI coach that plans the week, sends each session to your Garmin, then reads what you did. Free during the beta.</p>
        <NuxtLink to="/register" class="cr-btn">Request access</NuxtLink>
      </div>
    </section>

    <section class="cr-sec">
      <LandingReveal class="cr-head">
        <p class="cr-k">01 · Plan to wrist</p>
        <h2>One tap.<br /><span>Every step, every target.</span></h2>
      </LandingReveal>
      <div class="cr-send">
        <LandingAppToday :mode="mode" :vitals="false" class="cr-today" />
        <div class="cr-beam" :class="{ on: beaming }" aria-hidden="true"><i v-for="n in 6" :key="n" :style="{ animationDelay: `${n * 0.1}s` }" /></div>
        <div class="cr-small">
          <LandingAppWatch :mode="mode" :size="220" :running="sent" :speed="45" />
          <p class="cr-status" :class="{ ok: sent }">{{ sent ? 'Workout on your watch' : beaming ? 'Sending…' : 'Waiting for a workout' }}</p>
        </div>
      </div>
      <button class="cr-send-btn" @click="send">{{ sent ? 'Send again' : 'Send to watch' }}</button>
    </section>

    <section class="cr-sec">
      <LandingReveal class="cr-head">
        <p class="cr-k">02 · The bezel is your week</p>
        <h2>Life moves the arcs.<br /><span>The coach keeps them balanced.</span></h2>
      </LandingReveal>
      <div class="cr-evs">
        <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
      </div>
      <div class="cr-weekrow">
        <div class="cr-bezel">
          <LandingAppWatch :mode="mode" :size="260" :bezel="bezel" :running="false" />
          <p class="cr-status">Mon at the top, clockwise</p>
        </div>
        <LandingAppWeek :mode="mode" :event="event" ghosts class="cr-board" />
      </div>
    </section>

    <section class="cr-sec">
      <LandingReveal class="cr-head">
        <p class="cr-k">03 · After the beep</p>
        <h2>How did it feel?<br /><span>Then the numbers.</span></h2>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="cr-two">
        <LandingAppDebrief :autoplay="shown" />
        <LandingAppTelemetry compact />
      </LandingReveal>
    </section>

    <section class="cr-sec">
      <LandingReveal class="cr-head">
        <p class="cr-k">04 · Overnight</p>
        <h2>It keeps working<br /><span>while you sleep.</span></h2>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="cr-two cr-two--r">
        <LandingAppSleep :show="shown" />
        <div class="cr-ringcard"><LandingAppRing :size="200" /></div>
      </LandingReveal>
    </section>

    <section class="cr-end">
      <p class="cr-clock">06:40</p>
      <h2>Wake up to<br /><span>a plan that fits.</span></h2>
      <NuxtLink to="/register" class="cr-btn">Request access</NuxtLink>
      <p class="cr-fine">Garmin or intervals.icu · triathlon, running or cycling</p>
    </section>

    <footer class="cr-foot">
      <span>Crown · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.cr {
  --cond: 'Big Shoulders Display', 'Anybody', sans-serif;
  --neo: #d7ff3a;
  min-height: 100vh;
  background: #000;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.cr-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.cr-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--cond);
  font-weight: 900;
  font-size: 26px;
  letter-spacing: 0.06em;
}
.cr-logo i {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 3px solid var(--neo);
  box-shadow: 0 0 12px var(--neo);
}
.cr-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.cr-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--neo);
  color: #000;
  font-weight: 700;
  font-size: 15px;
  white-space: nowrap;
  transition: box-shadow 0.3s;
}
.cr-btn:hover {
  box-shadow: 0 0 36px -4px var(--neo);
}
.cr-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.cr-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  grid-template-areas: 'l w r' 'f f f';
  align-items: center;
  gap: 20px 30px;
  max-width: 1400px;
  margin: 0 auto;
  padding: 30px clamp(16px, 4vw, 48px) 0;
}
.cr-h1 {
  margin: 0;
  font-family: var(--cond);
  font-weight: 900;
  font-size: clamp(56px, 8vw, 140px);
  line-height: 0.85;
  text-transform: uppercase;
  letter-spacing: -0.01em;
}
.cr-h1.l {
  grid-area: l;
  text-align: right;
}
.cr-h1.r {
  grid-area: r;
  color: var(--neo);
}
.cr-watch-hero {
  grid-area: w;
  position: relative;
  padding: 30px;
}
.cr-glow {
  position: absolute;
  inset: -10%;
  border-radius: 50%;
  background: radial-gradient(closest-side, rgba(215, 255, 58, 0.12), transparent);
  animation: cr-pulse 3s ease-in-out infinite;
}
@keyframes cr-pulse {
  50% {
    transform: scale(1.08);
    opacity: 0.6;
  }
}
.cr-call {
  position: absolute;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
  white-space: nowrap;
}
.cr-call::before {
  content: '';
  display: inline-block;
  width: 24px;
  height: 1px;
  margin: 0 8px 3px 0;
  background: var(--ap-mute);
}
.c1 {
  top: 10%;
  right: -60%;
}
.c2 {
  top: 52%;
  right: -46%;
}
.c3 {
  bottom: 8%;
  left: -42%;
}
.cr-hero-foot {
  grid-area: f;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 16px 28px;
  margin-top: 10px;
  text-align: center;
}
.cr-hero-foot p {
  max-width: 420px;
  margin: 0;
  font-size: 15px;
  line-height: 1.55;
  color: var(--ap-ink2);
}
.cr-modes,
.cr-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.cr-modes button,
.cr-evs button {
  padding: 8px 15px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-size: 13px;
  color: var(--ap-mute);
  transition: all 0.25s;
}
.cr-modes button.on,
.cr-evs button.on {
  border-color: var(--neo);
  color: var(--neo);
}
.cr-sec {
  max-width: 1240px;
  margin: 0 auto;
  padding: 140px clamp(16px, 4vw, 40px) 0;
}
.cr-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--neo);
}
h2 {
  margin: 10px 0 30px;
  font-family: var(--cond);
  font-weight: 800;
  font-size: clamp(44px, 6vw, 92px);
  line-height: 0.9;
  text-transform: uppercase;
}
h2 span {
  color: var(--ap-mute);
}
.cr-send {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) 120px auto;
  align-items: center;
  gap: 20px;
}
.cr-beam {
  position: relative;
  height: 4px;
}
.cr-beam i {
  position: absolute;
  top: 0;
  left: 0;
  width: 6px;
  height: 4px;
  border-radius: 2px;
  background: var(--neo);
  box-shadow: 0 0 10px var(--neo);
  opacity: 0;
}
.cr-beam.on i {
  animation: cr-fly 0.7s linear both;
}
@keyframes cr-fly {
  0% {
    left: 0;
    opacity: 0;
  }
  20% {
    opacity: 1;
  }
  100% {
    left: 100%;
    opacity: 0;
  }
}
.cr-small {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
}
.cr-status {
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.cr-status.ok {
  color: var(--neo);
}
.cr-send-btn {
  margin-top: 26px;
  padding: 12px 22px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: #000;
  font-weight: 600;
  font-size: 14px;
}
.cr-evs {
  margin-bottom: 22px;
}
.cr-weekrow {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 30px;
  align-items: center;
}
.cr-bezel {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}
.cr-days {
  display: flex;
  gap: 14px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--ap-mute);
}
.cr-two {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
  gap: 20px;
  align-items: start;
}
.cr-two--r {
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
}
.cr-ringcard {
  display: grid;
  place-items: center;
  height: 100%;
  min-height: 260px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.cr-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 170px 16px 130px;
  text-align: center;
}
.cr-clock {
  margin: 0;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 78;
  font-weight: 800;
  font-size: clamp(90px, 16vw, 220px);
  line-height: 0.9;
  color: var(--neo);
  text-shadow: 0 0 40px rgba(215, 255, 58, 0.35);
}
.cr-fine {
  margin-top: 16px;
  font-size: 13px;
  color: var(--ap-mute);
}
.cr-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid var(--ap-line);
  font-size: 12px;
  color: var(--ap-mute);
}
.cr-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 1100px) {
  .cr-call {
    display: none;
  }
}
@media (max-width: 900px) {
  .cr-hero {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'l' 'w' 'r' 'f';
    text-align: center;
  }
  .cr-h1.l,
  .cr-h1.r {
    text-align: center;
  }
  .cr-watch-hero {
    justify-self: center;
  }
  .cr-send,
  .cr-weekrow,
  .cr-two,
  .cr-two--r {
    grid-template-columns: minmax(0, 1fr);
  }
  .cr-beam {
    height: 40px;
    width: 4px;
    justify-self: center;
  }
  .cr-beam.on i {
    animation-name: cr-fly-v;
  }
}
@keyframes cr-fly-v {
  0% {
    top: 0;
    opacity: 0;
  }
  20% {
    opacity: 1;
  }
  100% {
    top: 100%;
    opacity: 0;
  }
}
@media (max-width: 560px) {
  .cr-bar nav a:first-child {
    display: none;
  }
  .cr-watch-hero :deep(.ap-w) {
    width: 290px !important;
    height: 290px !important;
    --u: 2.9px !important;
  }
  .cr-watch-hero {
    padding: 14px;
  }
  .cr-sec {
    padding-top: 100px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cr-glow {
    animation: none;
  }
}
</style>
