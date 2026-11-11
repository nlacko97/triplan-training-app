<script setup lang="ts">
/**
 * Landing design "Countdown" (cobalt race poster, tri). The page is a season
 * to an A-race. The hero is a race bib whose clock ticks down; below, a
 * sticky season strip lights up phase by phase as you scroll (base, build,
 * peak, taper, race and after), and each phase shows the app doing that
 * phase's job with live components.
 */
import { APP_DARK, RECORDS, SEASON } from '~/utils/landing-app'
import { RACE } from '~/utils/landing-more'

definePageMeta({ layout: false })
useHead({
  title: 'Countdown · From today to the start line',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Anton&display=swap' },
  ],
})

const PHASES = [
  { key: 'base', name: 'Base', weeks: 'Weeks 1–14', h: 'Build the engine.', p: 'Tell it the race and the hours you have. It sketches the season, then drafts one week at a time from what you actually did, so the plan never runs ahead of you.' },
  { key: 'build', name: 'Build', weeks: 'Weeks 15–28', h: 'Absorb the work.', p: 'The heavy weeks are where life gets in the way. Bad nights soften the day, trips reshuffle the week, and every key session is read back so you know it landed.' },
  { key: 'peak', name: 'Peak', weeks: 'Weeks 29–34', h: 'Sharpen.', p: 'Records find themselves from your files. Fitness is plotted against fatigue. Run form is judged at your own pace, so you know what to fix before it counts.' },
  { key: 'taper', name: 'Taper', weeks: 'Weeks 35–37', h: 'Arrive fresh.', p: 'Volume drops, intensity stays. The morning check watches HRV and sleep so race week is about resting, not worrying.' },
  { key: 'race', name: 'Race', weeks: 'Day 207', h: 'Then tell everyone.', p: 'Your friends saw every session on the way. Your season comes back as Wrapped: the hours, the records, the longest week, ready to share.' },
] as const

const PH_COL: Record<string, string> = { base: 'var(--ap-swim)', build: 'var(--ap-bike)', peak: 'var(--ap-run)', taper: 'var(--ap-warn)' }
const maxH = Math.max(...SEASON.map((s) => s.h))
const RANGE: Record<string, [number, number]> = { base: [0, 13], build: [14, 27], peak: [28, 33], taper: [34, 36], race: [36, 36] }

/* live countdown (client only, so SSR and hydration agree) */
const left = ref<{ d: number; h: string; m: string; s: string } | null>(null)
let tick: ReturnType<typeof setInterval> | undefined
function update() {
  const ms = new Date('2027-05-30T07:00:00+03:00').getTime() - Date.now()
  const t = Math.max(0, Math.floor(ms / 1000))
  left.value = {
    d: Math.floor(t / 86400),
    h: String(Math.floor((t % 86400) / 3600)).padStart(2, '0'),
    m: String(Math.floor((t % 3600) / 60)).padStart(2, '0'),
    s: String(t % 60).padStart(2, '0'),
  }
}

/* which phase is on screen */
const phase = ref(0)
const secs = ref<HTMLElement[]>([])
let io: IntersectionObserver | undefined
onMounted(() => {
  update()
  tick = setInterval(update, 1000)
  io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (phase.value = Number((e.target as HTMLElement).dataset.i))), {
    rootMargin: '-40% 0px -55% 0px',
  })
  secs.value.forEach((el) => io!.observe(el))
})
onBeforeUnmount(() => {
  clearInterval(tick)
  io?.disconnect()
})
const range = computed(() => RANGE[PHASES[phase.value]!.key]!)
const strained = ref(true)
</script>

<template>
  <div class="cd" :style="APP_DARK">
    <header class="cd-bar">
      <NuxtLink to="/welcome" class="cd-logo">Countdown<i /></NuxtLink>
      <nav>
        <NuxtLink to="/welcome/features">Features</NuxtLink>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="cd-btn cd-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="cd-hero">
      <div class="cd-hero-copy">
        <p class="cd-k">AI coaching from today to the start line</p>
        <h1>Every day<br />counts <em>down.</em></h1>
        <p class="cd-lede">Pick the race. TriPlan plans the season, drafts each week from the one you just had, bends it when life happens and reads every session on the way. You just show up.</p>
        <div class="cd-cta">
          <NuxtLink to="/register" class="cd-btn">Pick your race</NuxtLink>
          <span>Free in beta · triathlon, running, cycling</span>
        </div>
      </div>
      <div class="cd-bib">
        <i class="pin" /><i class="pin" /><i class="pin" /><i class="pin" />
        <p class="cd-bib-top"><span>{{ RACE.name }}</span><span>{{ RACE.date }} 2027</span></p>
        <p class="cd-bib-n">{{ left ? left.d : RACE.days }}</p>
        <p class="cd-bib-u">days to go</p>
        <p class="cd-bib-clock">
          <template v-if="left">{{ left.h }}<i>:</i>{{ left.m }}<i>:</i>{{ left.s }}</template>
          <template v-else>--:--:--</template>
        </p>
        <div class="cd-bib-legs">
          <span v-for="l in RACE.legs" :key="l.sport" :style="{ '--sc': `var(--ap-${l.sport})` }"><b>{{ l.sport }}</b>{{ l.dist }}</span>
        </div>
      </div>
    </section>

    <div class="cd-strip" aria-hidden="true">
      <div class="cd-strip-bars">
        <i
          v-for="s in SEASON"
          :key="s.w"
          :class="{ in: s.w >= range[0] && s.w <= range[1] }"
          :style="{ height: `${(s.h / maxH) * 100}%`, background: PH_COL[s.phase] }"
        />
        <b class="flag">🏁</b>
      </div>
      <div class="cd-strip-lab">
        <span v-for="(p, i) in PHASES" :key="p.key" :class="{ on: phase === i }">{{ p.name }}</span>
      </div>
    </div>

    <section v-for="(p, i) in PHASES" :key="p.key" ref="secs" :data-i="i" class="cd-ph" :class="p.key">
      <LandingReveal class="cd-ph-h">
        <p class="cd-ph-k"><b>{{ String(i + 1).padStart(2, '0') }}</b>{{ p.name }} · {{ p.weeks }}</p>
        <h2>{{ p.h }}</h2>
        <p>{{ p.p }}</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="cd-ph-g">
        <template v-if="p.key === 'base'">
          <LandingAppWeek event="planned" class="g-wide" />
          <LandingAppBuilder :play="shown" />
          <div class="g-watch"><LandingAppWatch :size="230" :speed="50" /></div>
        </template>
        <template v-else-if="p.key === 'build'">
          <div class="g-toggle">
            <button :class="{ on: !strained }" @click="strained = false">Rested</button>
            <button :class="{ on: strained }" @click="strained = true">Rough night</button>
          </div>
          <LandingAppToday :strained="strained" class="g-wide" />
          <LandingAppTelemetry />
          <LandingAppZones :show="shown" />
        </template>
        <template v-else-if="p.key === 'peak'">
          <LandingAppFitness :show="shown" class="g-wide" />
          <LandingAppRecord v-for="r in RECORDS.slice(0, 3)" :key="r.label" :rec="r" :show="shown" />
          <LandingAppForm :show="shown" class="g-form" />
        </template>
        <template v-else-if="p.key === 'taper'">
          <LandingAppHrv :show="shown" class="g-wide" />
          <LandingAppSleep :show="shown" />
          <LandingAppRace :show="shown" />
        </template>
        <template v-else>
          <div class="g-wr"><LandingAppWrapped :width="270" /></div>
          <LandingAppFriends :count="3" />
        </template>
      </LandingReveal>
    </section>

    <section class="cd-end">
      <p class="cd-k">Your race, your season</p>
      <h2>What’s <em>yours?</em></h2>
      <div class="cd-race-in" aria-hidden="true">
        <span><small>A-race</small>Your race</span>
        <span><small>Date</small>dd / mm / yyyy</span>
        <span><small>Hours a week</small>8–12</span>
      </div>
      <NuxtLink to="/register" class="cd-btn">Build my season</NuxtLink>
    </section>

    <footer class="cd-foot">
      <span>Countdown · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.cd {
  --disp: 'Anton', 'Impact', sans-serif;
  --cob: #1430c4;
  --cob2: #0c1f8f;
  --neon: #d9ff3d;
  min-height: 100vh;
  background: var(--cob);
  color: #fff;
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.cd-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.cd-logo {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-family: var(--disp);
  font-size: 26px;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}
.cd-logo i {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--neon);
  animation: cd-blink 1s steps(2) infinite;
}
@keyframes cd-blink {
  50% {
    opacity: 0.2;
  }
}
.cd-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
}
.cd-btn {
  display: inline-flex;
  padding: 15px 26px;
  border-radius: 4px;
  background: var(--neon);
  color: #0a1350;
  font-family: var(--disp);
  font-size: 18px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  box-shadow: 5px 5px 0 #0a1350;
  transition:
    transform 0.15s,
    box-shadow 0.15s;
}
.cd-btn:hover {
  transform: translate(-2px, -2px);
  box-shadow: 7px 7px 0 #0a1350;
}
.cd-btn--sm {
  padding: 8px 14px;
  font-size: 14px;
  box-shadow: 3px 3px 0 #0a1350;
}
.cd-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--neon);
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 400;
  line-height: 0.9;
  text-transform: uppercase;
}
h1 em,
h2 em {
  font-style: normal;
  color: var(--neon);
}

.cd-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  align-items: center;
  gap: 50px;
  max-width: 1320px;
  margin: 0 auto;
  padding: 40px clamp(16px, 4vw, 48px) 100px;
}
h1 {
  margin: 18px 0 24px;
  font-size: clamp(72px, 11vw, 170px);
}
.cd-lede {
  max-width: 520px;
  font-size: 17px;
  line-height: 1.6;
  color: rgba(255, 255, 255, 0.85);
}
.cd-cta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 20px;
  margin-top: 32px;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.7);
}
.cd-bib {
  position: relative;
  padding: 36px 32px 28px;
  border-radius: 10px;
  background: #fbfaf6;
  color: #0a1350;
  box-shadow: 0 40px 80px -30px rgba(0, 0, 0, 0.6);
  transform: rotate(-3deg);
  animation: cd-sway 6s ease-in-out infinite;
  text-align: center;
}
@keyframes cd-sway {
  50% {
    transform: rotate(-1.5deg) translateY(-6px);
  }
}
.pin {
  position: absolute;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #fff, #9aa0ad 60%, #5b6070);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
}
.pin:nth-child(1) {
  top: 12px;
  left: 12px;
}
.pin:nth-child(2) {
  top: 12px;
  right: 12px;
}
.pin:nth-child(3) {
  bottom: 12px;
  left: 12px;
}
.pin:nth-child(4) {
  bottom: 12px;
  right: 12px;
}
.cd-bib-top {
  display: flex;
  justify-content: space-between;
  margin: 0;
  padding-bottom: 10px;
  border-bottom: 3px solid var(--cob);
  font-family: var(--disp);
  font-size: 20px;
  text-transform: uppercase;
  color: var(--cob);
}
.cd-bib-n {
  margin: 10px 0 0;
  font-family: var(--disp);
  font-size: clamp(130px, 17vw, 230px);
  line-height: 0.95;
  letter-spacing: -0.02em;
}
.cd-bib-u {
  margin: 0;
  font-family: var(--disp);
  font-size: 22px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
}
.cd-bib-clock {
  margin: 10px 0 18px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 22px;
  font-weight: 600;
  color: var(--cob);
}
.cd-bib-clock i {
  font-style: normal;
  opacity: 0.4;
}
.cd-bib-legs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.cd-bib-legs span {
  padding: 8px;
  border-radius: 6px;
  background: var(--sc);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
}
.cd-bib-legs b {
  display: block;
  font-family: var(--disp);
  font-weight: 400;
  font-size: 16px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

/* ── sticky season strip ── */
.cd-strip {
  position: sticky;
  top: 0;
  z-index: 10;
  padding: 12px clamp(16px, 4vw, 48px) 8px;
  background: color-mix(in srgb, var(--cob2) 92%, transparent);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
}
.cd-strip-bars {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 46px;
  max-width: 1240px;
  margin: 0 auto;
  padding-right: 30px;
}
.cd-strip-bars i {
  flex: 1;
  border-radius: 2px 2px 0 0;
  opacity: 0.25;
  transition:
    opacity 0.4s,
    transform 0.4s;
  transform-origin: bottom;
}
.cd-strip-bars i.in {
  opacity: 1;
  transform: scaleY(1.08);
}
.flag {
  position: absolute;
  right: 0;
  bottom: 0;
  font-size: 22px;
}
.cd-strip-lab {
  display: grid;
  grid-template-columns: 14fr 14fr 6fr 3fr 2fr;
  max-width: 1240px;
  margin: 6px auto 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.5);
}
.cd-strip-lab span {
  transition: color 0.3s;
}
.cd-strip-lab span.on {
  color: var(--neon);
}

/* ── phases ── */
.cd-ph {
  max-width: 1240px;
  margin: 0 auto;
  padding: 130px clamp(16px, 4vw, 48px) 40px;
}
.cd-ph.build,
.cd-ph.taper {
  max-width: none;
  background: var(--cob2);
  padding-left: max(clamp(16px, 4vw, 48px), calc((100vw - 1240px) / 2));
  padding-right: max(clamp(16px, 4vw, 48px), calc((100vw - 1240px) / 2));
  padding-bottom: 130px;
}
.cd-ph-h {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px 40px;
  align-items: end;
}
.cd-ph-k {
  grid-column: 1 / -1;
  display: flex;
  align-items: baseline;
  gap: 12px;
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.7);
}
.cd-ph-k b {
  font-family: var(--disp);
  font-weight: 400;
  font-size: 28px;
  color: var(--neon);
}
.cd-ph-h h2 {
  margin: 0;
  font-size: clamp(60px, 9vw, 140px);
}
.cd-ph-h > p:last-child {
  margin: 0;
  font-size: 16px;
  line-height: 1.65;
  color: rgba(255, 255, 255, 0.85);
}
.cd-ph-g {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin-top: 48px;
  align-items: start;
}
.g-wide {
  grid-column: 1 / -1;
}
.cd-ph.base .cd-ph-g > :nth-child(2) {
  grid-column: span 2;
}
.g-watch {
  display: grid;
  place-items: center;
  min-height: 100%;
  border-radius: 22px;
  background: rgba(0, 0, 0, 0.25);
}
.g-toggle {
  grid-column: 1 / -1;
  display: inline-flex;
  justify-self: start;
  gap: 4px;
  padding: 4px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.3);
}
.g-toggle button {
  padding: 8px 16px;
  border-radius: 4px;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.7);
}
.g-toggle button.on {
  background: var(--neon);
  color: #0a1350;
  font-weight: 600;
}
.cd-ph.build .cd-ph-g > :nth-child(3) {
  grid-column: span 2;
}
.g-form {
  grid-column: 1 / -1;
}
.cd-ph.race .cd-ph-g {
  grid-template-columns: auto minmax(0, 1fr);
  gap: 30px;
}
.g-wr {
  display: flex;
  justify-content: center;
}

.cd-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 22px;
  margin-top: 100px;
  padding: 140px 16px;
  background: var(--neon);
  color: #0a1350;
  text-align: center;
}
.cd-end .cd-k {
  color: #0a1350;
}
.cd-end h2 {
  font-size: clamp(80px, 13vw, 200px);
}
.cd-end h2 em {
  color: var(--cob);
}
.cd-end .cd-btn {
  background: #0a1350;
  color: var(--neon);
  box-shadow: 5px 5px 0 var(--cob);
}
.cd-race-in {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin: 8px 0;
}
.cd-race-in span {
  min-width: 170px;
  padding: 12px 16px;
  border: 2px solid #0a1350;
  border-radius: 4px;
  background: #fff;
  text-align: left;
  font-size: 15px;
  color: #5a6390;
}
.cd-race-in small {
  display: block;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #0a1350;
}
.cd-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  background: #0a1350;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.6);
}
.cd-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 960px) {
  .cd-hero,
  .cd-ph-h {
    grid-template-columns: minmax(0, 1fr);
  }
  .cd-ph-g,
  .cd-ph.race .cd-ph-g {
    grid-template-columns: minmax(0, 1fr);
  }
  .cd-ph-g > * {
    grid-column: auto !important;
  }
  .cd-bib {
    max-width: 440px;
    margin: 0 auto;
  }
}
@media (max-width: 560px) {
  .cd-bar nav a:not(.cd-btn) {
    display: none;
  }
  .cd-ph {
    padding-top: 90px;
  }
  .cd-strip-lab {
    font-size: 8px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cd-bib,
  .cd-logo i {
    animation: none;
  }
}
</style>
