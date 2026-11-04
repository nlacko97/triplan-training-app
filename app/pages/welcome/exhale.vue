<script setup lang="ts">
/**
 * Landing design "Exhale" (Second Wind, evolved). The app's own dark UI
 * floating in a slow aurora that breathes with your recovery: calm and slow
 * on a rested morning, warm and quick after a rough night. Every card is the
 * real app's layout running on demo data.
 */
import { DEMO_EVENTS, type DemoEvent } from '~/utils/landing-demo'
import { APP_DARK } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Exhale · Train with your recovery, not against it',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&display=swap' },
  ],
})

/* recovery state: auto-breathes between a good and a bad morning until touched */
const strained = ref(false)
const touched = ref(false)
function setState(v: boolean) {
  touched.value = true
  strained.value = v
}

/* aurora */
const canvas = ref<HTMLCanvasElement | null>(null)
let raf = 0
let cycle: ReturnType<typeof setInterval> | undefined
function aurora(reduce: boolean) {
  const c = canvas.value
  if (!c) return
  const ctx = c.getContext('2d')!
  const resize = () => {
    c.width = Math.round(c.clientWidth / 3)
    c.height = Math.round(c.clientHeight / 3)
  }
  resize()
  window.addEventListener('resize', resize)
  const calm = [[47, 165, 138], [61, 127, 184], [88, 178, 120], [40, 90, 130]]
  const hot = [[255, 84, 66], [232, 146, 56], [196, 58, 85], [150, 60, 40]]
  let mix = 0
  let phase = 0
  let prev = performance.now()
  const blobs = [
    { x: 0.2, y: 0.3, r: 0.55, sx: 0.07, sy: 0.05 },
    { x: 0.75, y: 0.25, r: 0.5, sx: 0.05, sy: 0.08 },
    { x: 0.55, y: 0.8, r: 0.6, sx: 0.06, sy: 0.04 },
    { x: 0.1, y: 0.85, r: 0.45, sx: 0.04, sy: 0.07 },
  ]
  const frame = (now: number) => {
    const dt = Math.min(64, now - prev) / 1000
    prev = now
    mix += ((strained.value ? 1 : 0) - mix) * Math.min(1, dt * 1.2)
    // ~6 breaths a minute rested, ~16 strained
    phase += dt * (2 * Math.PI) * (0.1 + mix * 0.17)
    const breath = 0.5 + 0.5 * Math.sin(phase)
    const t = now / 1000
    ctx.fillStyle = '#0b0a09'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.globalCompositeOperation = 'lighter'
    blobs.forEach((b, i) => {
      const col = calm[i]!.map((v, k) => Math.round(v + (hot[i]![k]! - v) * mix))
      const x = (b.x + Math.sin(t * b.sx + i) * 0.12) * c.width
      const y = (b.y + Math.cos(t * b.sy + i * 2) * 0.1) * c.height
      const r = b.r * Math.max(c.width, c.height) * (0.75 + breath * 0.3)
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(${col.join(',')},${0.22 + breath * 0.12})`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, c.width, c.height)
    })
    ctx.globalCompositeOperation = 'source-over'
    root.value?.style.setProperty('--breath', (0.94 + breath * 0.12).toFixed(3))
    if (!reduce) raf = requestAnimationFrame(frame)
  }
  frame(performance.now())
}
const root = ref<HTMLElement | null>(null)

/* tilt the phone toward the pointer */
const tilt = ref({ x: 0, y: 0 })
function onMove(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return
  tilt.value = { x: (e.clientX / innerWidth - 0.5) * 10, y: (e.clientY / innerHeight - 0.5) * -8 }
}

/* the rest of the product, briefly */
const MORE = [
  ['On your wrist', 'Structured workouts go straight to your Garmin, with targets in watts, pace or heart rate.'],
  ['It remembers', 'Injuries, races, what works for you. The coach keeps a notebook you can read and edit.'],
  ['Runs, rides, tris', 'Built for triathlon, at home with runners and cyclists too.'],
] as const

/* week */
const event = ref<DemoEvent['key']>('travel')
const accepted = ref(false)
watch(event, () => (accepted.value = false))
const trigger = computed(() => DEMO_EVENTS.find((e) => e.key === event.value)!.trigger)

onMounted(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  aurora(reduce)
  cycle = setInterval(() => {
    if (!touched.value) strained.value = !strained.value
  }, 7000)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  clearInterval(cycle)
})
</script>

<template>
  <div ref="root" class="ex" :style="APP_DARK" @pointermove="onMove">
    <header class="ex-bar">
      <NuxtLink to="/welcome" class="ex-logo"><i class="ex-breathe" />Exhale</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="ex-btn ex-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="ex-hero" :class="{ hot: strained }">
      <canvas ref="canvas" class="ex-aurora" aria-hidden="true" />
      <div class="ex-hero-copy">
        <p class="ex-k">AI coaching for swim, bike and run</p>
        <h1>Train with your recovery,<br /><em>not against it.</em></h1>
        <p class="ex-lede">Every morning the coach reads your HRV, sleep and last session, then shapes today around them. Hard when you’re ready. Easy when you’re not. Always with your OK.</p>
        <div class="ex-state" role="group" aria-label="Recovery state">
          <button :class="{ on: !strained }" @click="setState(false)"><i />Rested morning</button>
          <button :class="{ on: strained }" @click="setState(true)"><i />Rough night</button>
        </div>
        <div class="ex-cta">
          <NuxtLink to="/register" class="ex-btn">Request access</NuxtLink>
          <span>Free during the beta · Garmin or intervals.icu</span>
        </div>
      </div>
      <div class="ex-phone-wrap">
        <div class="ex-phone" :style="{ transform: `perspective(1200px) rotateY(${tilt.x - 8}deg) rotateX(${tilt.y + 4}deg)` }">
          <div class="ex-notch" />
          <div class="ex-screen">
            <p class="ex-scr-k">Week 2 of 37 · Base <b>● this week</b></p>
            <p class="ex-scr-h">Block B, week 1</p>
            <LandingAppToday :strained="strained" stack />
          </div>
        </div>
        <div class="ex-halo ex-breathe" />
      </div>
    </section>

    <section class="ex-sec">
      <LandingReveal class="ex-head">
        <p class="ex-k">The week</p>
        <h2>Life moves.<br /><em>Your week moves with it.</em></h2>
        <p class="ex-body">Tell the coach what’s coming, or let your watch tell it. It redrafts the week with the same rules a good coach uses: hard days never back to back, quality kept, volume trimmed when stress rises. You accept the draft, or you don’t.</p>
      </LandingReveal>
      <div class="ex-evs" role="group" aria-label="What happened">
        <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
      </div>
      <p class="ex-trigger">{{ trigger }}</p>
      <div class="ex-week">
        <LandingAppWeek :event="event" :ghosts="!accepted" class="ex-board" />
        <LandingAppChat :event="event" :accepted="accepted" class="ex-chat" @accept="accepted = true" />
      </div>
    </section>

    <section class="ex-sec">
      <LandingReveal class="ex-head">
        <p class="ex-k">Every session</p>
        <h2>Read back to you,<br /><em>rep by rep.</em></h2>
        <p class="ex-body">Drag through the ride. The coach finds the reps on its own, checks them against the plan and tells you if they held: power, heart rate, drift, time in zone.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="ex-analysis">
        <div class="ex-debrief">
          <small>Coach debrief</small>
          <p>“Threshold 3×12′ held together. Rep 3 within 2 W of rep 1, heart rate drift 3.1%. That’s ready for 3×15′ next week.”</p>
        </div>
        <LandingAppTelemetry glow class="ex-tel" />
        <LandingAppZones :show="shown" class="ex-zones" />
      </LandingReveal>
    </section>

    <section class="ex-sec ex-rec">
      <LandingReveal class="ex-head">
        <p class="ex-k">Recovery</p>
        <h2>Measured against<br /><em>you, not an average.</em></h2>
        <p class="ex-body">HRV is compared with your own 60-day normal, alongside sleep, resting heart rate and Body Battery. When the numbers sag for a few days in a row, the coach notices before you do.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="ex-rec-grid">
        <div class="ex-ring-card">
          <LandingAppRing :strained="shown && strained" :size="200" />
          <button class="ex-flip" @click="setState(!strained)">{{ strained ? 'Show a rested morning' : 'Show a rough night' }}</button>
        </div>
        <LandingAppHrv :show="shown" />
      </LandingReveal>
    </section>

    <section class="ex-sec">
      <div class="ex-more">
        <LandingReveal v-for="(f, i) in MORE" :key="f[0]" class="ex-more-c" :style="{ transitionDelay: `${i * 0.1}s` }">
          <b>{{ f[0] }}</b>
          <p>{{ f[1] }}</p>
        </LandingReveal>
      </div>
    </section>

    <section class="ex-end">
      <div class="ex-breath ex-breathe" />
      <h2>Breathe in.<br /><em>Then train.</em></h2>
      <NuxtLink to="/register" class="ex-btn">Request access</NuxtLink>
    </section>

    <footer class="ex-foot">
      <span>Exhale · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.ex {
  --serif: 'Instrument Serif', Georgia, serif;
  --hi: #5fd3b0;
  min-height: 100vh;
  background: #0b0a09;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.ex-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.ex-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--serif);
  font-size: 26px;
}
.ex-breathe {
  transform: scale(var(--breath, 1));
}
.ex-logo i {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: radial-gradient(circle, #fff 0, var(--hi) 60%, transparent 70%);
  box-shadow: 0 0 18px var(--hi);
}
.ex-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.ex-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: #0b0a09;
  font-weight: 600;
  font-size: 15px;
  transition:
    transform 0.25s,
    box-shadow 0.25s;
}
.ex-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 10px 40px -8px var(--hi);
}
.ex-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}

.ex-hero {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  align-items: center;
  gap: 40px;
  min-height: 100vh;
  padding: 110px clamp(16px, 5vw, 72px) 70px;
}
.ex-hero.hot {
  --hi: #ff7a5c;
}
.ex-aurora {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  filter: blur(30px);
}
.ex-hero::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 200px;
  background: linear-gradient(transparent, #0b0a09);
}
.ex-hero-copy,
.ex-phone-wrap {
  position: relative;
  z-index: 2;
}
.ex-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
h1,
h2 {
  font-family: var(--serif);
  font-weight: 400;
  letter-spacing: -0.01em;
  line-height: 0.98;
}
h1 {
  margin: 18px 0 22px;
  font-size: clamp(48px, 7vw, 104px);
}
h2 {
  margin: 12px 0 18px;
  font-size: clamp(40px, 5vw, 72px);
}
h1 em,
h2 em {
  color: var(--hi);
  transition: color 1.2s;
}
.ex-lede {
  max-width: 520px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.ex-state {
  display: inline-flex;
  gap: 4px;
  margin: 28px 0 30px;
  padding: 4px;
  border-radius: 99px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(10px);
}
.ex-state button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  border-radius: 99px;
  font-size: 13px;
  color: var(--ap-mute);
  transition:
    background 0.4s,
    color 0.4s;
}
.ex-state button i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #5fd3b0;
}
.ex-state button:last-child i {
  background: #ff7a5c;
}
.ex-state button.on {
  background: rgba(255, 255, 255, 0.12);
  color: var(--ap-ink);
}
.ex-cta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
}
.ex-cta span {
  font-size: 13px;
  color: var(--ap-mute);
}
.ex-phone-wrap {
  display: flex;
  justify-content: center;
}
.ex-phone {
  position: relative;
  z-index: 2;
  width: 360px;
  max-width: 100%;
  padding: 14px;
  border-radius: 48px;
  background: #1a1916;
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.08) inset,
    0 40px 120px -30px rgba(0, 0, 0, 0.9),
    0 0 80px -20px var(--hi);
  transition:
    transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1),
    box-shadow 1.2s;
}
.ex-notch {
  width: 96px;
  height: 26px;
  margin: 2px auto 8px;
  border-radius: 99px;
  background: #000;
}
.ex-screen {
  padding: 6px 4px 8px;
  border-radius: 36px;
  background: var(--ap-bg);
  overflow: hidden;
}
.ex-scr-k {
  margin: 10px 14px 2px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ex-scr-k b {
  color: var(--ap-accent);
  font-weight: 400;
}
.ex-scr-h {
  margin: 0 14px 12px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 22px;
  letter-spacing: -0.02em;
}
.ex-screen :deep(.ap-today) {
  border-radius: 26px;
  padding: 18px 16px;
}
.ex-halo {
  position: absolute;
  inset: 8% 0;
  z-index: 1;
  border-radius: 50%;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--hi) 30%, transparent), transparent);
  filter: blur(20px);
}

.ex-sec {
  max-width: 1200px;
  margin: 0 auto;
  padding: 120px clamp(16px, 4vw, 40px) 0;
}
.ex-head {
  max-width: 640px;
}
.ex-body {
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.ex-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 30px;
}
.ex-evs button {
  padding: 10px 18px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-size: 14px;
  color: var(--ap-ink2);
  transition: all 0.3s;
}
.ex-evs button.on {
  border-color: var(--hi);
  color: var(--ap-ink);
  background: color-mix(in srgb, var(--hi) 12%, transparent);
  box-shadow: 0 0 24px -6px var(--hi);
}
.ex-trigger {
  margin: 14px 0 22px;
  font-family: var(--serif);
  font-style: italic;
  font-size: 22px;
  color: var(--ap-mute);
}
.ex-week {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 22px;
  align-items: start;
}
.ex-board {
  --ap-hi: var(--hi);
}
.ex-board :deep(.ap-wk-s.changed) {
  box-shadow:
    0 0 0 1.5px var(--hi),
    0 0 22px -2px var(--hi);
}
.ex-chat {
  min-height: 320px;
}
.ex-analysis {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
  gap: 20px;
  margin-top: 40px;
}
.ex-debrief {
  grid-column: 1 / -1;
  padding: 22px 26px;
  border-radius: 22px;
  background: linear-gradient(120deg, color-mix(in srgb, var(--hi) 14%, var(--ap-card)), var(--ap-card));
  border: 1px solid var(--ap-line);
}
.ex-debrief small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ex-debrief p {
  margin: 8px 0 0;
  font-family: var(--serif);
  font-size: clamp(22px, 2.6vw, 30px);
  line-height: 1.25;
}
.ex-rec-grid {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 20px;
  margin-top: 40px;
}
.ex-ring-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  padding: 24px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.ex-flip {
  font-size: 12px;
  color: var(--ap-mute);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.ex-more {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
}
.ex-more-c {
  padding: 26px;
  border-radius: 22px;
  border: 1px solid var(--ap-line);
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.04), transparent);
}
.ex-more-c b {
  font-family: var(--serif);
  font-weight: 400;
  font-size: 28px;
}
.ex-more-c p {
  margin: 8px 0 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.ex-end {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 160px 16px 140px;
  text-align: center;
}
.ex-breath {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 460px;
  height: 460px;
  margin: -230px 0 0 -230px;
  border-radius: 50%;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--hi) 26%, transparent), transparent);
}
.ex-end h2 {
  position: relative;
  margin-bottom: 30px;
}
.ex-end .ex-btn {
  position: relative;
}
.ex-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid var(--ap-line);
  font-size: 12px;
  color: var(--ap-mute);
}
.ex-foot nav {
  display: flex;
  gap: 18px;
}

@media (max-width: 960px) {
  .ex-hero {
    grid-template-columns: minmax(0, 1fr);
    padding-top: 96px;
  }
  .ex-week,
  .ex-analysis,
  .ex-rec-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .ex-more {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 560px) {
  .ex-bar nav a:first-child {
    display: none;
  }
  .ex-phone {
    width: 100%;
    border-radius: 40px;
    padding: 10px;
  }
  .ex-sec {
    padding-top: 90px;
  }
  .ex-breath {
    width: 320px;
    height: 320px;
    margin: -160px 0 0 -160px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ex-phone {
    transform: none !important;
  }
}
</style>
