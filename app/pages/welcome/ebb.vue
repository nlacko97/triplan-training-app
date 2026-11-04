<script setup lang="ts">
/**
 * Landing design "Ebb" (generalist, light). Recovery is a tide: the water
 * rises after a good night and falls after a rough one, and today's session
 * (the app's Today card) floats on it, swapping to something easier when the
 * tide is low. Works for runners, cyclists and triathletes.
 */
import { DEMO_EVENTS, DEMO_MODES, type DemoEvent, type DemoMode } from '~/utils/landing-demo'
import { APP_LIGHT, READINESS } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Ebb · Training that rises and falls with you',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght,SOFT@9..144,300..700,100&display=swap' },
  ],
})

const mode = ref<DemoMode>('run')
const low = ref(false)
const touched = ref(false)
function setLow(v: boolean) {
  touched.value = true
  low.value = v
}
const score = computed(() => READINESS[low.value ? 'strained' : 'rested'].score)

/* the tide: three sine layers redrawn each frame, level eased toward readiness */
const back = ref<SVGPathElement | null>(null)
const mid = ref<SVGPathElement | null>(null)
const front = ref<SVGPathElement | null>(null)
const hero = ref<HTMLElement | null>(null)
let raf = 0
let cycle: ReturnType<typeof setInterval> | undefined
function tide(reduce: boolean) {
  let level = 0.5
  const W = 1440
  const H = 900
  const wave = (t: number, y: number, amp: number, len: number, speed: number, phase: number) => {
    let d = `M0 ${H} L0 ${y.toFixed(1)}`
    for (let x = 0; x <= W; x += 24) d += ` L${x} ${(y + Math.sin(x / len + t * speed + phase) * amp + Math.sin(x / (len * 0.43) - t * speed * 0.7) * amp * 0.35).toFixed(1)}`
    return `${d} L${W} ${H} Z`
  }
  const frame = (now: number) => {
    const t = now / 1000
    const target = low.value ? 0.72 : 0.44
    level += (target - level) * 0.025
    const y = level * H
    const amp = low.value ? 9 : 14
    back.value?.setAttribute('d', wave(t, y - 18, amp, 160, 0.5, 0))
    mid.value?.setAttribute('d', wave(t, y, amp, 210, 0.7, 2))
    front.value?.setAttribute('d', wave(t, y + 22, amp * 0.8, 130, 0.9, 4))
    hero.value?.style.setProperty('--level', level.toFixed(4))
    hero.value?.style.setProperty('--bob', (Math.sin(t * 1.3) * 6).toFixed(2) + 'px')
    if (!reduce) raf = requestAnimationFrame(frame)
  }
  frame(performance.now())
}

/* the week */
const event = ref<DemoEvent['key']>('busy')
const accepted = ref(false)
watch([event, mode], () => (accepted.value = false))

onMounted(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  tide(reduce)
  cycle = setInterval(() => {
    if (!touched.value) low.value = !low.value
  }, 6500)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  clearInterval(cycle)
})
</script>

<template>
  <div class="eb" :style="APP_LIGHT">
    <section ref="hero" class="eb-hero">
      <header class="eb-bar">
        <NuxtLink to="/welcome" class="eb-logo">ebb<i>&amp;</i>flow</NuxtLink>
        <nav>
          <NuxtLink to="/login">Sign in</NuxtLink>
          <NuxtLink to="/register" class="eb-btn eb-btn--sm">Request access</NuxtLink>
        </nav>
      </header>

      <div class="eb-copy">
        <div class="eb-modes" role="group" aria-label="Your sport">
          <button v-for="m in DEMO_MODES" :key="m.key" :class="{ on: mode === m.key }" @click="mode = m.key">{{ m.label }}</button>
        </div>
        <h1>Training that rises<br />and falls <em>with you.</em></h1>
        <p class="eb-lede">An AI coach that reads your HRV, sleep and every session, then lets the plan follow. Strong morning, the hard work stays. Low tide, it waits a day.</p>
        <div class="eb-tide-ctl">
          <button :class="{ on: !low }" @click="setLow(false)">Slept well</button>
          <button :class="{ on: low }" @click="setLow(true)">Rough night</button>
          <span class="eb-gauge"><b>{{ score }}</b> readiness</span>
        </div>
      </div>

      <div class="eb-sea">
        <svg class="eb-water" viewBox="0 0 1440 900" preserveAspectRatio="none" aria-hidden="true">
          <path ref="back" class="w1" />
          <path ref="mid" class="w2" />
        </svg>
        <div class="eb-float">
          <LandingAppToday :mode="mode" :strained="low" :vitals="false" />
        </div>
        <svg class="eb-water eb-water--front" viewBox="0 0 1440 900" preserveAspectRatio="none" aria-hidden="true">
          <path ref="front" class="w3" />
        </svg>
      </div>
    </section>

    <section class="eb-sec eb-sec--water">
      <LandingReveal class="eb-head">
        <p class="eb-k">The week</p>
        <h2>Plans that bend<br /><em>without breaking.</em></h2>
        <p class="eb-body">Tell the coach what the week really looks like. It drafts a new one around it, keeping the sessions that matter and the rules that keep you healthy. You accept it in one tap.</p>
      </LandingReveal>
      <div class="eb-evs">
        <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
      </div>
      <div class="eb-week">
        <LandingAppWeek :mode="mode" :event="event" :ghosts="!accepted" />
        <LandingAppChat :mode="mode" :event="event" :accepted="accepted" class="eb-chat" @accept="accepted = true" />
      </div>
    </section>

    <section class="eb-sec">
      <LandingReveal class="eb-head">
        <p class="eb-k">Every session</p>
        <h2>The coach was<br /><em>watching, too.</em></h2>
        <p class="eb-body">Each upload is read rep by rep: what you did against what was planned, how your heart rate held, how much was truly easy.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="eb-an">
        <LandingAppTelemetry />
        <LandingAppZones :show="shown" />
      </LandingReveal>
    </section>

    <section class="eb-sec">
      <LandingReveal v-slot="{ shown }" class="eb-rec">
        <div>
          <p class="eb-k">Recovery</p>
          <h2>Your normal,<br /><em>not anyone else’s.</em></h2>
          <p class="eb-body">HRV is judged against your own 60-day band. A single low morning is noise; three in a row is a pattern, and the coach treats it like one.</p>
        </div>
        <LandingAppHrv :show="shown" />
      </LandingReveal>
    </section>

    <section class="eb-end">
      <h2>Come in,<br /><em>the water’s fine.</em></h2>
      <NuxtLink to="/register" class="eb-btn">Request access</NuxtLink>
      <p>Running, cycling or triathlon · Garmin or intervals.icu · free during the beta</p>
      <div class="eb-end-wave" aria-hidden="true" />
    </section>

    <footer class="eb-foot">
      <span>Ebb · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.eb {
  --serif: 'Fraunces', Georgia, serif;
  --sea: #2e5c7e;
  --sea-2: #4f86ad;
  --sea-3: #8db6d3;
  min-height: 100vh;
  background: #f3f1ea;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.eb-hero {
  --level: 0.44;
  --bob: 0px;
  position: relative;
  min-height: 1000px;
  overflow: hidden;
  background: linear-gradient(#f3f1ea 40%, #e9eef0);
}
.eb-bar {
  position: relative;
  z-index: 4;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.eb-logo {
  font-family: var(--serif);
  font-variation-settings: 'SOFT' 100;
  font-weight: 600;
  font-size: 26px;
  letter-spacing: -0.02em;
}
.eb-logo i {
  font-weight: 300;
  color: var(--sea-2);
  margin: 0 2px;
}
.eb-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.eb-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: #f3f1ea;
  font-weight: 600;
  font-size: 15px;
  transition: transform 0.25s;
}
.eb-btn:hover {
  transform: translateY(-2px);
}
.eb-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.eb-copy {
  position: relative;
  z-index: 3;
  max-width: 860px;
  padding: 30px clamp(16px, 5vw, 72px) 0;
}
.eb-modes {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 99px;
  background: rgba(0, 0, 0, 0.05);
}
.eb-modes button {
  padding: 7px 14px;
  border-radius: 99px;
  font-size: 13px;
  color: var(--ap-mute);
  transition: all 0.3s;
}
.eb-modes button.on {
  background: #fff;
  color: var(--ap-ink);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
}
h1,
h2 {
  font-family: var(--serif);
  font-variation-settings: 'SOFT' 100;
  font-weight: 400;
  letter-spacing: -0.03em;
  line-height: 1;
}
h1 em,
h2 em {
  font-weight: 300;
  color: var(--sea);
}
h1 {
  margin: 22px 0 18px;
  font-size: clamp(44px, 5.6vw, 84px);
}
h2 {
  margin: 12px 0 18px;
  font-size: clamp(36px, 4.6vw, 64px);
}
.eb-lede {
  max-width: 500px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.eb-tide-ctl {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 24px;
}
.eb-tide-ctl button {
  padding: 9px 16px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  background: #fff;
  font-size: 13px;
  color: var(--ap-mute);
  transition: all 0.3s;
}
.eb-tide-ctl button.on {
  border-color: var(--sea);
  color: var(--sea);
}
.eb-gauge {
  margin-left: 8px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.eb-gauge b {
  font-family: 'Anybody', sans-serif;
  font-size: 22px;
  color: var(--ap-ink);
  margin-right: 4px;
}
.eb-sea {
  position: absolute;
  inset: 0;
  top: 520px;
}
.eb-float {
  position: absolute;
  z-index: 2;
  right: clamp(16px, 6vw, 110px);
  width: min(460px, calc(100% - 32px));
  /* card bottom rides 60px under the waterline */
  top: calc(var(--level) * 100% - 250px + var(--bob));
  transform: rotate(calc(var(--bob) * 0.25deg));
}
.eb-float :deep(.ap-today) {
  box-shadow: 0 30px 60px -30px rgba(20, 50, 70, 0.4);
}
.eb-water {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
}
.eb-water--front {
  z-index: 3;
  pointer-events: none;
}
.w1 {
  fill: var(--sea-3);
  opacity: 0.55;
}
.w2 {
  fill: var(--sea-2);
  opacity: 0.75;
}
.w3 {
  fill: var(--sea);
  opacity: 0.82;
}
.eb-sec {
  max-width: 1200px;
  margin: 0 auto;
  padding: 120px clamp(16px, 4vw, 40px) 0;
}
.eb-sec--water {
  max-width: none;
  margin: 0;
  padding-bottom: 100px;
  padding-left: max(clamp(16px, 4vw, 40px), calc((100% - 1200px) / 2));
  padding-right: max(clamp(16px, 4vw, 40px), calc((100% - 1200px) / 2));
  background: var(--sea);
  color: #f3f1ea;
  --ap-mute-on: #b9cfdd;
}
.eb-sec--water h2 em {
  color: var(--sea-3);
}
.eb-sec--water .eb-body {
  color: #dbe7ee;
}
.eb-sec--water .eb-k {
  color: var(--sea-3);
}
.eb-head {
  max-width: 640px;
}
.eb-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--sea);
}
.eb-body {
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.eb-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 30px 0 22px;
}
.eb-evs button {
  padding: 10px 18px;
  border-radius: 99px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  font-size: 14px;
  color: #f3f1ea;
  transition: all 0.3s;
}
.eb-evs button.on {
  background: #f3f1ea;
  color: var(--sea);
}
.eb-week {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 22px;
  align-items: start;
}
.eb-week :deep(.ap-wk) {
  --ap-hi: #f0b429;
}
.eb-chat {
  min-height: 300px;
}
.eb-chat :deep(.ln small),
.eb-chat :deep(.act span) {
  color: #b9cfdd;
}
.eb-an {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
  gap: 20px;
  margin-top: 36px;
}
.eb-rec {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 40px;
  align-items: center;
}
.eb-end {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  margin-top: 120px;
  padding: 120px 16px 180px;
  text-align: center;
  overflow: hidden;
}
.eb-end h2 {
  margin-bottom: 20px;
}
.eb-end p {
  margin-top: 12px;
  font-size: 13px;
  color: var(--ap-mute);
}
.eb-end-wave {
  position: absolute;
  left: -10%;
  right: -10%;
  bottom: -40px;
  height: 140px;
  background: radial-gradient(60% 100% at 50% 100%, var(--sea-2), transparent 70%);
  opacity: 0.35;
  animation: eb-swell 6s ease-in-out infinite;
}
@keyframes eb-swell {
  50% {
    transform: translateY(-16px) scaleX(1.04);
  }
}
.eb-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid var(--ap-line);
  font-size: 12px;
  color: var(--ap-mute);
}
.eb-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 960px) {
  .eb-hero {
    min-height: 1180px;
  }
  .eb-sea {
    top: 600px;
  }
  .eb-float {
    left: 16px;
    right: 16px;
    width: auto;
    top: calc(var(--level) * 100% - 250px + var(--bob));
  }
  .eb-week,
  .eb-an,
  .eb-rec {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 560px) {
  .eb-bar nav a:first-child {
    display: none;
  }
  .eb-hero {
    min-height: 1220px;
  }
  .eb-sea {
    top: 660px;
  }
  .eb-sec {
    padding-top: 90px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .eb-end-wave {
    animation: none;
  }
}
</style>
