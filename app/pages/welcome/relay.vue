<script setup lang="ts">
/**
 * Landing design "Relay" (night navy, tri). One day with the app as a relay:
 * the page pins and scrolls sideways through eight handoffs, from the morning
 * readiness check to Sunday's draft, each one a live app component. A baton
 * runs along the clock at the top. On phones the track stacks vertically.
 * After the day: the long game (race, fitness, Wrapped).
 */
import { APP_DARK, RECORDS } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Relay · Every part of your day, handed off',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&display=swap' },
  ],
})

const LEGS = [
  { t: '06:40', k: 'Wake', h: 'The watch hands over the night.', p: 'HRV against your own 60-day normal, sleep, resting heart rate and Body Battery, read before you are out of bed.' },
  { t: '06:45', k: 'Decide', h: 'Today, shaped by last night.', p: 'A rough night turns the threshold run into an easy swim. The hard session moves two days on, so hard days still never touch.' },
  { t: '07:10', k: 'Ask', h: 'Life gets a say.', p: 'Tell the coach what changed. It proposes the swap, checks it against the plan rules, and waits for your Apply. One tap undoes it.' },
  { t: '12:30', k: 'Build', h: 'Write a workout like a text.', p: 'Type it the way you would say it. The builder draws the structure at your own paces and sends it to your watch.' },
  { t: '17:45', k: 'Run it', h: 'Your watch knows the plan.', p: 'Each step with its target in pace, watts or heart rate. No phone, no guessing.' },
  { t: '19:00', k: 'Read back', h: 'The session, read rep by rep.', p: 'The coach finds the reps, checks them against the plan and writes you two lines. You rate the effort; it remembers.' },
  { t: '21:30', k: 'Share', h: 'Reactions from people who get it.', p: 'Friends see the session, never your heart rate, HRV or map. Plan Thursday’s track together, each at your own pace.' },
  { t: 'Sun 18:00', k: 'Hand off', h: 'Next week is already drafted.', p: 'The week you had, reviewed. The next one drafted with a line on why. Nothing changes until you accept.' },
] as const

const rail = ref<HTMLElement | null>(null)
const track = ref<HTMLElement | null>(null)
const progress = ref(0)
const wide = ref(true)
const active = computed(() => Math.min(LEGS.length - 1, Math.round(progress.value * (LEGS.length - 1))))
const seen = ref(new Set<number>([0]))
watch(active, (a) => seen.value.add(a))

let raf = 0
function onScroll() {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(() => {
    const r = rail.value
    const tr = track.value
    if (!r || !tr) return
    if (!wide.value) {
      tr.style.transform = ''
      return
    }
    const box = r.getBoundingClientRect()
    const total = r.offsetHeight - innerHeight
    progress.value = Math.min(1, Math.max(0, -box.top / Math.max(1, total)))
    // glide so the current leg sits centred, easing between neighbours
    const legs = tr.children as HTMLCollectionOf<HTMLElement>
    const f = progress.value * (legs.length - 1)
    const i0 = Math.floor(f)
    const i1 = Math.min(legs.length - 1, i0 + 1)
    const c = (el: HTMLElement) => el.offsetLeft + el.offsetWidth / 2
    // dwell on each leg, then slide: hold the first and last 25% of each step
    const t = Math.min(1, Math.max(0, (f - i0 - 0.25) / 0.5))
    const ease = t * t * (3 - 2 * t)
    const center = c(legs[i0]!) + (c(legs[i1]!) - c(legs[i0]!)) * ease
    tr.style.transform = `translate3d(${innerWidth / 2 - center}px,0,0)`
  })
}
let mq: MediaQueryList | undefined
function onMq() {
  wide.value = !!mq?.matches
  if (!wide.value) LEGS.forEach((_, i) => seen.value.add(i))
  onScroll()
}
onMounted(() => {
  mq = window.matchMedia('(min-width: 900px) and (prefers-reduced-motion: no-preference)')
  mq.addEventListener('change', onMq)
  onMq()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll)
})
onBeforeUnmount(() => {
  mq?.removeEventListener('change', onMq)
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onScroll)
  cancelAnimationFrame(raf)
})
</script>

<template>
  <div class="rl" :style="APP_DARK">
    <header class="rl-bar">
      <NuxtLink to="/welcome" class="rl-logo"><i />Relay</NuxtLink>
      <nav>
        <NuxtLink to="/welcome/features">Features</NuxtLink>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="rl-btn rl-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="rl-hero">
      <div class="rl-hero-copy">
        <p class="rl-k">AI coaching for swim, bike and run</p>
        <h1>Nothing gets <em>dropped.</em></h1>
        <p class="rl-lede">Your watch, your plan, your coach and your friends, passing one day between them: what you slept, what you can handle, what you did, what comes next. Scroll the day.</p>
        <div class="rl-cta">
          <NuxtLink to="/register" class="rl-btn">Request access</NuxtLink>
          <span>Free during the beta · Garmin or intervals.icu</span>
        </div>
      </div>
      <div class="rl-hero-phone">
        <LandingAppPhone time="6:41" tab="home" :width="320"><LandingAppHome /></LandingAppPhone>
        <svg class="rl-lane" viewBox="0 0 400 600" aria-hidden="true"><path d="M20 580 C 120 420, 40 260, 200 200 S 380 40, 380 20" /></svg>
      </div>
    </section>

    <section ref="rail" class="rl-rail" :style="{ height: wide ? `${LEGS.length * 85}vh` : 'auto' }">
      <div class="rl-pin">
        <div class="rl-clock" aria-hidden="true">
          <div class="rl-clock-line"><i :style="{ width: `${progress * 100}%` }" /><b :style="{ left: `${progress * 100}%` }" /></div>
          <span v-for="(l, i) in LEGS" :key="l.t" :class="{ on: i <= active }" :style="{ left: `${(i / (LEGS.length - 1)) * 100}%` }">{{ l.t }}</span>
        </div>
        <div ref="track" class="rl-track">
          <article v-for="(l, i) in LEGS" :key="l.k" class="rl-leg" :class="{ on: i === active, seen: seen.has(i) }">
            <header>
              <span class="rl-n">{{ String(i + 1).padStart(2, '0') }}</span>
              <span class="rl-t">{{ l.t }} · {{ l.k }}</span>
            </header>
            <h2>{{ l.h }}</h2>
            <p>{{ l.p }}</p>
            <div class="rl-stage" :class="`s${i}`">
              <template v-if="i === 0">
                <LandingAppRing :size="190" />
                <LandingAppSleep :show="seen.has(0)" />
              </template>
              <LandingAppToday v-else-if="i === 1" :strained="seen.has(1)" />
              <LandingAppProposal v-else-if="i === 2 && seen.has(2)" />
              <LandingAppBuilder v-else-if="i === 3 && seen.has(3)" />
              <template v-else-if="i === 4">
                <LandingAppWatch strained :size="250" :speed="60" :running="active === 4" />
                <div class="rl-steps">
                  <small>Easy swim 2k · on your watch</small>
                  <LandingAppStructure :steps="[{ min: 8, z: 1 }, { min: 26, z: 2 }, { min: 6, z: 1 }]" :height="50" />
                </div>
              </template>
              <template v-else-if="i === 5">
                <LandingAppTelemetry compact :autoplay="active === 5" />
                <LandingAppDebrief v-if="seen.has(5)" title="Threshold 3×12′" />
              </template>
              <template v-else-if="i === 6">
                <LandingAppFriends :count="2" />
                <LandingAppShared :resolved="seen.has(6)" />
              </template>
              <template v-else-if="i === 7">
                <LandingAppSunday :play="seen.has(7)" />
                <LandingAppWeek event="planned" :today="null" :rows-below="9999" />
              </template>
            </div>
          </article>
        </div>
      </div>
    </section>

    <section class="rl-long">
      <LandingReveal class="rl-long-h">
        <p class="rl-k">The long game</p>
        <h2>Days add up. <em>So does the app.</em></h2>
        <p>A season outline to your A-race, drafted one week at a time. Fitness you can watch build, records that find themselves, and a Season Wrapped to share when it’s done.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="rl-long-g">
        <LandingAppRace :show="shown" class="rl-race" />
        <LandingAppFitness :show="shown" class="rl-fit" />
        <div class="rl-wr"><LandingAppWrapped :width="240" /></div>
        <LandingAppRecord :rec="RECORDS[2]!" :show="shown" class="rl-rec" />
      </LandingReveal>
    </section>

    <section class="rl-end">
      <svg class="rl-end-lane" viewBox="0 0 1200 200" preserveAspectRatio="none" aria-hidden="true"><path d="M0 160 C 300 160, 400 40, 600 40 S 900 160, 1200 160" /></svg>
      <h2>Take the <em>baton.</em></h2>
      <NuxtLink to="/register" class="rl-btn">Request access</NuxtLink>
    </section>

    <footer class="rl-foot">
      <span>Relay · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.rl {
  --disp: 'Archivo', 'Sora', sans-serif;
  --baton: #ffb020;
  --night: #080c15;
  min-height: 100vh;
  background: var(--night);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.rl-bar {
  position: relative;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.rl-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--disp);
  font-variation-settings: 'wdth' 125;
  font-weight: 900;
  font-size: 20px;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}
.rl-logo i {
  width: 26px;
  height: 7px;
  border-radius: 4px;
  background: var(--baton);
  transform: rotate(-24deg);
  box-shadow: 0 0 16px var(--baton);
}
.rl-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.rl-btn {
  display: inline-flex;
  padding: 14px 24px;
  border-radius: 6px;
  background: var(--baton);
  color: #1a1200;
  font-family: var(--disp);
  font-variation-settings: 'wdth' 110;
  font-weight: 800;
  font-size: 15px;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  transition:
    transform 0.2s,
    box-shadow 0.2s;
}
.rl-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 14px 40px -12px var(--baton);
}
.rl-btn--sm {
  padding: 8px 14px;
  font-size: 12px;
}
.rl-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--baton);
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 900;
  line-height: 0.9;
  letter-spacing: -0.01em;
  text-transform: uppercase;
}
h1 em,
h2 em {
  font-style: normal;
  color: var(--baton);
}

.rl-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  align-items: center;
  gap: 40px;
  max-width: 1320px;
  margin: 0 auto;
  padding: 40px clamp(16px, 4vw, 48px) 80px;
}
h1 {
  margin: 18px 0 22px;
  font-variation-settings: 'wdth' 62;
  font-size: clamp(64px, 11vw, 168px);
}
.rl-lede {
  max-width: 520px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.rl-cta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
  margin-top: 30px;
  font-size: 13px;
  color: var(--ap-mute);
}
.rl-hero-phone {
  position: relative;
  display: flex;
  justify-content: center;
}
.rl-hero-phone > :first-child {
  position: relative;
  z-index: 2;
  transform: rotate(4deg);
}
.rl-lane {
  position: absolute;
  inset: -40px -60px;
  width: calc(100% + 120px);
  height: calc(100% + 80px);
  fill: none;
  stroke: var(--baton);
  stroke-width: 3;
  stroke-dasharray: 14 12;
  opacity: 0.6;
  animation: rl-dash 2s linear infinite;
}
@keyframes rl-dash {
  to {
    stroke-dashoffset: -52;
  }
}

/* ── the day rail ── */
.rl-rail {
  position: relative;
}
.rl-pin {
  position: sticky;
  top: 0;
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background:
    radial-gradient(60% 50% at 50% 0%, rgba(255, 176, 32, 0.08), transparent 70%),
    var(--night);
}
.rl-clock {
  position: relative;
  flex: none;
  height: 64px;
  margin: 18px clamp(40px, 6vw, 90px) 0;
}
.rl-clock-line {
  position: absolute;
  left: 0;
  right: 0;
  top: 12px;
  height: 2px;
  background: #1d2433;
}
.rl-clock-line i {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--baton);
}
.rl-clock-line b {
  position: absolute;
  top: -6px;
  width: 34px;
  height: 14px;
  margin-left: -17px;
  border-radius: 7px;
  background: var(--baton);
  box-shadow: 0 0 22px var(--baton);
}
.rl-clock span {
  position: absolute;
  top: 26px;
  transform: translateX(-50%);
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  white-space: nowrap;
  color: #4d5770;
  transition: color 0.3s;
}
.rl-clock span.on {
  color: var(--ap-ink);
}
.rl-track {
  flex: 1;
  display: flex;
  gap: 40px;
  align-items: stretch;
  padding: 10px clamp(16px, 6vw, 90px) 40px;
  will-change: transform;
}
.rl-leg {
  flex: none;
  display: flex;
  flex-direction: column;
  width: min(1040px, 82vw);
  padding: 28px 32px;
  border-radius: 28px;
  border: 1px solid #1d2433;
  background: linear-gradient(170deg, #101626, #0b0f1b);
  opacity: 0.35;
  transform: scale(0.96);
  transition:
    opacity 0.5s,
    transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1),
    border-color 0.5s;
}
.rl-leg.on {
  opacity: 1;
  transform: none;
  border-color: color-mix(in srgb, var(--baton) 45%, #1d2433);
}
.rl-leg header {
  display: flex;
  align-items: center;
  gap: 14px;
}
.rl-n {
  font-family: var(--disp);
  font-variation-settings: 'wdth' 62;
  font-weight: 900;
  font-size: 44px;
  line-height: 1;
  color: var(--baton);
}
.rl-t {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.rl-leg h2 {
  margin: 14px 0 10px;
  font-variation-settings: 'wdth' 80;
  font-size: clamp(30px, 3.4vw, 50px);
}
.rl-leg > p {
  max-width: 620px;
  margin: 0 0 20px;
  font-size: 15px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.rl-stage {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 20px;
  align-items: flex-start;
}
.rl-stage > * {
  flex: 1;
  min-width: 0;
}
.rl-stage.s0 {
  align-items: center;
}
.rl-stage.s0 > :first-child,
.rl-stage.s4 > :first-child {
  flex: none;
}
.rl-stage.s2 > *,
.rl-stage.s3 > * {
  max-width: 640px;
}
.rl-stage.s4 {
  align-items: center;
  gap: 40px;
}
.rl-steps small {
  display: block;
  margin-bottom: 10px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.rl-stage.s5 > :first-child {
  flex: 1.5;
}
.rl-stage.s7 > :last-child {
  flex: 1.6;
}

/* ── long game ── */
.rl-long {
  max-width: 1240px;
  margin: 0 auto;
  padding: 140px clamp(16px, 4vw, 48px) 0;
}
.rl-long-h {
  max-width: 700px;
}
.rl-long-h h2 {
  margin: 14px 0 18px;
  font-variation-settings: 'wdth' 70;
  font-size: clamp(44px, 6vw, 92px);
}
.rl-long-h p {
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.rl-long-g {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) auto;
  grid-template-areas:
    'race fit wr'
    'race rec wr';
  gap: 18px;
  margin-top: 40px;
}
.rl-race {
  grid-area: race;
}
.rl-fit {
  grid-area: fit;
}
.rl-wr {
  grid-area: wr;
}
.rl-rec {
  grid-area: rec;
}

.rl-end {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 30px;
  padding: 170px 16px 150px;
  text-align: center;
}
.rl-end h2 {
  position: relative;
  font-variation-settings: 'wdth' 62;
  font-size: clamp(64px, 12vw, 180px);
}
.rl-end-lane {
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  width: 100%;
  height: 200px;
  transform: translateY(-50%);
  fill: none;
  stroke: var(--baton);
  stroke-width: 2;
  stroke-dasharray: 14 12;
  opacity: 0.35;
  animation: rl-dash 2s linear infinite;
}
.rl-end .rl-btn {
  position: relative;
}
.rl-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid #1d2433;
  font-size: 12px;
  color: var(--ap-mute);
}
.rl-foot nav {
  display: flex;
  gap: 18px;
}

@media (max-width: 899px), (prefers-reduced-motion: reduce) {
  .rl-pin {
    position: static;
    height: auto;
    overflow: visible;
  }
  .rl-clock {
    display: none;
  }
  .rl-track {
    flex-direction: column;
    gap: 22px;
    padding: 0 clamp(16px, 4vw, 48px);
    transform: none !important;
  }
  .rl-leg {
    width: auto;
    opacity: 1;
    transform: none;
    padding: 22px 18px;
  }
  .rl-stage {
    flex-direction: column;
    align-items: stretch;
  }
  .rl-stage > * {
    max-width: none !important;
  }
  .rl-stage.s0,
  .rl-stage.s4 {
    align-items: center;
  }
  .rl-stage.s0 > :last-child {
    align-self: stretch;
  }
}
@media (max-width: 960px) {
  .rl-hero {
    grid-template-columns: minmax(0, 1fr);
  }
  .rl-long-g {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'race' 'fit' 'rec' 'wr';
  }
  .rl-wr {
    display: flex;
    justify-content: center;
  }
}
@media (max-width: 560px) {
  .rl-bar nav a:not(.rl-btn) {
    display: none;
  }
  .rl-lane {
    display: none;
  }
}
</style>
