<script setup lang="ts">
/**
 * Landing design "Cadence" (generalist, light, Taper's precision with a
 * pulse). A heart-rate line runs along the header and its beat follows the
 * section you're reading: resting in the hero, the live session trace in the
 * analysis, asleep in recovery. Hard sessions on the week board beat faster.
 */
import { DEMO_EVENTS, DEMO_MODES, type DemoEvent, type DemoMode } from '~/utils/landing-demo'
import { APP_LIGHT, SESSION } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Cadence · Coaching with a pulse',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Darker+Grotesque:wght@500;700;900&display=swap' },
  ],
})

const mode = ref<DemoMode>('ride')
const strained = ref(false)

/* which section is on screen sets the header's heart rate */
type Beat = { key: string; bpm: number; label: string }
const BEATS: Record<string, Beat> = {
  hero: { key: 'hero', bpm: 48, label: 'resting · 06:40' },
  week: { key: 'week', bpm: 72, label: 'reading the week' },
  session: { key: 'session', bpm: 0, label: 'live · threshold ride' },
  rest: { key: 'rest', bpm: 41, label: 'asleep · 03:12' },
}
const current = ref<Beat>(BEATS.hero!)
const at = ref(0)
const bpm = computed(() => (current.value.key === 'session' ? SESSION[at.value]?.hr ?? 140 : current.value.bpm + (strained.value && current.value.key === 'hero' ? 6 : 0)))
const root = ref<HTMLElement | null>(null)
let io: IntersectionObserver | undefined

/* week */
const event = ref<DemoEvent['key']>('lowhrv')
const accepted = ref(false)
watch([event, mode], () => (accepted.value = false))

/* header trace: one heartbeat shape repeated; its period follows bpm */
const beatPath = (() => {
  let d = 'M0 20'
  for (let i = 0; i < 12; i++) {
    const x = i * 60
    d += ` L${x + 18} 20 L${x + 22} 16 L${x + 26} 20 L${x + 30} 20 L${x + 33} 4 L${x + 37} 34 L${x + 41} 20 L${x + 48} 20 L${x + 52} 15 L${x + 56} 20 L${x + 60} 20`
  }
  return d
})()

onMounted(() => {
  io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) current.value = BEATS[(e.target as HTMLElement).dataset.beat!]!
    },
    { rootMargin: '-45% 0px -45% 0px' },
  )
  root.value?.querySelectorAll('[data-beat]').forEach((el) => io!.observe(el))
})
onBeforeUnmount(() => io?.disconnect())
</script>

<template>
  <div ref="root" class="cd" :style="{ ...APP_LIGHT, '--beat': `${(60 / Math.max(30, bpm)).toFixed(3)}s` }">
    <header class="cd-bar">
      <NuxtLink to="/welcome" class="cd-logo">cadence<i /></NuxtLink>
      <div class="cd-ecg" aria-hidden="true">
        <svg viewBox="0 0 720 40" preserveAspectRatio="none"><path :d="beatPath" /></svg>
      </div>
      <div class="cd-bpm" aria-live="off">
        <b>{{ bpm }}</b><span>bpm<br />{{ current.label }}</span>
      </div>
      <NuxtLink to="/register" class="cd-btn cd-btn--sm">Request access</NuxtLink>
    </header>

    <section class="cd-hero" data-beat="hero">
      <div class="cd-modes" role="group" aria-label="Your sport">
        <button v-for="m in DEMO_MODES" :key="m.key" :class="{ on: mode === m.key }" @click="mode = m.key">{{ m.label }}</button>
      </div>
      <h1>
        <span v-for="(w, i) in ['Coaching', 'with', 'a', 'pulse.']" :key="w" class="cd-w" :style="{ animationDelay: `calc(var(--beat) * ${i} / 4)` }">{{ w }}</span>
      </h1>
      <div class="cd-hero-row">
        <p class="cd-lede">An AI coach for runners, riders and triathletes. It reads your heart before it reads your plan: HRV, sleep and every session, every day. Then it tells you what today should be.</p>
        <div class="cd-cta">
          <NuxtLink to="/register" class="cd-btn">Request access</NuxtLink>
          <span>Free in beta · Garmin or intervals.icu</span>
        </div>
      </div>
      <div class="cd-today">
        <div class="cd-ring">
          <LandingAppRing :strained="strained" :size="210" />
          <div class="cd-sw">
            <button :class="{ on: !strained }" @click="strained = false">Good night</button>
            <button :class="{ on: strained }" @click="strained = true">Bad night</button>
          </div>
        </div>
        <LandingAppToday :mode="mode" :strained="strained" class="cd-card" />
      </div>
    </section>

    <section class="cd-sec" data-beat="week">
      <div class="cd-sec-h">
        <span class="cd-n">01 / week</span>
        <h2>Hard days beat faster.<br /><span>They never touch.</span></h2>
        <p>Watch the board: the key sessions pulse. When the week changes, the coach redrafts it so two of them never land back to back, and keeps the one that matters most.</p>
      </div>
      <div class="cd-evs">
        <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
      </div>
      <div class="cd-week">
        <LandingAppWeek :mode="mode" :event="event" :ghosts="!accepted" class="cd-board" />
        <LandingAppChat :mode="mode" :event="event" :accepted="accepted" class="cd-chat" @accept="accepted = true" />
      </div>
    </section>

    <section class="cd-sec" data-beat="session">
      <div class="cd-sec-h">
        <span class="cd-n">02 / session</span>
        <h2>The header is now<br /><span>this ride’s heart.</span></h2>
        <p>Scrub the trace and the number up top follows it. That’s the level the coach reads at: every sample, every rep, how the heart drifts against the power.</p>
      </div>
      <LandingReveal v-slot="{ shown }" class="cd-an">
        <LandingAppTelemetry v-model:at="at" />
        <LandingAppZones :show="shown" />
      </LandingReveal>
    </section>

    <section class="cd-sec" data-beat="rest">
      <div class="cd-sec-h">
        <span class="cd-n">03 / recovery</span>
        <h2>Slowest at night.<br /><span>That’s the point.</span></h2>
        <p>Overnight HRV and resting heart rate, set against your own 60-day normal. When they drift for days in a row, the coach shifts the hard work before you feel it in a session.</p>
      </div>
      <LandingReveal v-slot="{ shown }" :fx="false"><LandingAppHrv :show="shown" :height="170" /></LandingReveal>
    </section>

    <section class="cd-end">
      <h2>Keep the beat.</h2>
      <NuxtLink to="/register" class="cd-btn">Request access</NuxtLink>
    </section>

    <footer class="cd-foot">
      <span>Cadence · a working name for TriPlan</span>
      <nav><NuxtLink to="/login">Sign in</NuxtLink><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.cd {
  --disp: 'Darker Grotesque', 'Sora', sans-serif;
  --red: #ce281b;
  min-height: 100vh;
  background: #faf9f5;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.cd-bar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 20px;
  padding: 12px clamp(16px, 4vw, 40px);
  background: rgba(250, 249, 245, 0.88);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--ap-line);
}
.cd-logo {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--disp);
  font-weight: 900;
  font-size: 28px;
  letter-spacing: -0.02em;
}
.cd-logo i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--red);
  animation: cd-pulse var(--beat) infinite;
}
@keyframes cd-pulse {
  0%,
  100% {
    transform: scale(1);
  }
  12% {
    transform: scale(1.6);
  }
  24% {
    transform: scale(1);
  }
  34% {
    transform: scale(1.25);
  }
}
.cd-ecg {
  height: 34px;
  overflow: hidden;
  mask-image: linear-gradient(90deg, transparent, #000 15%, #000 85%, transparent);
}
.cd-ecg svg {
  width: 200%;
  height: 100%;
  animation: cd-scroll calc(var(--beat) * 6) linear infinite;
}
.cd-ecg path {
  fill: none;
  stroke: var(--red);
  stroke-width: 1.6;
  vector-effect: non-scaling-stroke;
}
@keyframes cd-scroll {
  to {
    transform: translateX(-50%);
  }
}
.cd-bpm {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 170px;
}
.cd-bpm b {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 78;
  font-weight: 800;
  font-size: 30px;
  font-variant-numeric: tabular-nums;
  color: var(--red);
  min-width: 2.2ch;
  text-align: right;
}
.cd-bpm span {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  line-height: 1.35;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.cd-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: #faf9f5;
  font-weight: 600;
  font-size: 15px;
  white-space: nowrap;
  transition: background 0.25s;
}
.cd-btn:hover {
  background: var(--red);
}
.cd-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.cd-hero {
  max-width: 1320px;
  margin: 0 auto;
  padding: 48px clamp(16px, 4vw, 40px) 0;
}
.cd-modes,
.cd-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.cd-modes button,
.cd-evs button {
  padding: 8px 15px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  background: #fff;
  font-size: 13px;
  color: var(--ap-mute);
  transition: all 0.25s;
}
.cd-modes button.on,
.cd-evs button.on {
  background: var(--ap-ink);
  border-color: var(--ap-ink);
  color: #faf9f5;
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 900;
  letter-spacing: -0.03em;
  line-height: 0.82;
}
h1 {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.22em;
  margin: 26px 0 44px;
  font-size: clamp(76px, 13vw, 210px);
}
.cd-w {
  display: inline-block;
  animation: cd-thump var(--beat) infinite;
  transform-origin: 50% 90%;
}
.cd-w:last-child {
  color: var(--red);
}
@keyframes cd-thump {
  0%,
  100% {
    transform: none;
  }
  10% {
    transform: scaleY(1.06) translateY(-2%);
  }
  22% {
    transform: none;
  }
}
.cd-hero-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-end;
  gap: 20px 40px;
}
.cd-lede {
  max-width: 560px;
  margin: 0;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.cd-cta {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}
.cd-cta span {
  font-size: 12px;
  color: var(--ap-mute);
}
.cd-today {
  display: grid;
  grid-template-columns: 290px minmax(0, 1fr);
  gap: 20px;
  margin-top: 50px;
}
.cd-ring {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  padding: 22px;
  border-radius: 22px;
  background: #fff;
  border: 1px solid var(--ap-line);
}
.cd-ring :deep(.ap-ring b) {
  animation: cd-chip var(--beat) infinite;
}
.cd-sw {
  display: flex;
  gap: 4px;
}
.cd-sw button {
  padding: 6px 12px;
  border-radius: 99px;
  font-size: 12px;
  color: var(--ap-mute);
}
.cd-sw button.on {
  background: var(--ap-bg);
  color: var(--ap-ink);
}
.cd-sec {
  max-width: 1320px;
  margin: 0 auto;
  padding: 140px clamp(16px, 4vw, 40px) 0;
}
.cd-sec-h {
  display: grid;
  grid-template-columns: 130px minmax(0, 1.7fr) minmax(0, 1fr);
  gap: 24px;
  align-items: end;
  margin-bottom: 30px;
}
.cd-n {
  align-self: start;
  margin-top: 12px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--red);
}
h2 {
  margin: 0;
  font-size: clamp(48px, 5.8vw, 88px);
}
h2 span {
  color: var(--ap-mute);
}
.cd-sec-h p {
  margin: 0 0 8px;
  font-size: 15px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.cd-evs {
  margin-bottom: 18px;
}
.cd-week {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 20px;
  align-items: start;
}
.cd-board :deep(.ap-wk-s[data-intensity='hard']:not(.dropped)) {
  animation: cd-chip calc(var(--beat) * 0.6) infinite;
}
.cd-board :deep(.ap-wk-s[data-intensity='mod']:not(.dropped)) {
  animation: cd-chip calc(var(--beat) * 1.2) infinite;
}
@keyframes cd-chip {
  0%,
  100% {
    scale: 1;
  }
  15% {
    scale: 1.04;
  }
}
.cd-an {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
  gap: 20px;
}
.cd-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 30px;
  padding: 180px 16px 140px;
  text-align: center;
}
.cd-end h2 {
  font-size: clamp(64px, 11vw, 180px);
  animation: cd-thump var(--beat) infinite;
}
.cd-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 40px);
  border-top: 1px solid var(--ap-line);
  font-size: 12px;
  color: var(--ap-mute);
}
.cd-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 1000px) {
  .cd-today,
  .cd-week,
  .cd-an {
    grid-template-columns: minmax(0, 1fr);
  }
  .cd-sec-h {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }
  .cd-n {
    margin: 0;
  }
}
@media (max-width: 640px) {
  .cd-bar {
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 10px;
  }
  .cd-bar .cd-btn--sm {
    display: none;
  }
  .cd-bpm {
    min-width: 0;
  }
  .cd-bpm span {
    display: none;
  }
  .cd-sec {
    padding-top: 100px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cd-w,
  .cd-logo i,
  .cd-ecg svg,
  .cd-end h2,
  .cd-ring :deep(.ap-ring b),
  .cd-board :deep(.ap-wk-s) {
    animation: none !important;
  }
}
</style>
