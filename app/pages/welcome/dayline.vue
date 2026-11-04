<script setup lang="ts">
/**
 * Landing design "Dayline". One day with the app, told by scrolling: the
 * phone stays pinned while the sky behind it runs from dawn to night and the
 * screen walks through the real flow: morning Home, a rough-night chat, the
 * session sent to the watch, the watch running it, the debrief, then sleep.
 */
import { APP_DARK } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Dayline · One day with your coach',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Syne:wght@500;700;800&display=swap' },
  ],
})

const STEPS = [
  { t: '06:40', sky: ['#2a2140', '#e7a17a'], ink: 'light', k: 'Wake up', h: 'Your watch reports in before you do.', p: 'Overnight HRV, sleep and resting heart rate land in the app while you sleep. Home opens on what today is, and whether you’re ready for it.' },
  { t: '07:05', sky: ['#f4c79a', '#f6f1e6'], ink: 'dark', k: 'Breakfast', h: 'Rough night? The coach already noticed.', p: 'HRV is 14% under your normal. The coach suggests swapping the threshold run for an easy swim and moving the hard work to Wednesday. You say yes.' },
  { t: '12:30', sky: ['#f6f1e6', '#dfe9ef'], ink: 'dark', k: 'Lunch', h: 'One tap, and it’s on your wrist.', p: 'The session goes to your Garmin with every step and target. No typing intervals into a watch at the pool edge.' },
  { t: '18:10', sky: ['#f0a36f', '#7a3b4f'], ink: 'light', k: 'The session', h: 'The watch runs it. You just swim.', p: 'Warm-up, main set, cool-down, with the targets the coach set. The watch buzzes at every change.' },
  { t: '19:30', sky: ['#4a2a46', '#1c1830'], ink: 'light', k: 'After', h: 'How did it feel? One number, one line.', p: 'Your answer sits next to the data. The coach reads both and tells you what it means for the rest of the week.' },
  { t: '23:10', sky: ['#121426', '#07080f'], ink: 'light', k: 'Night', h: 'Then it sleeps on it.', p: 'Sleep stages, Body Battery and tomorrow’s HRV feed the next morning. The loop starts again, a little smarter.' },
] as const

const step = ref(0)
const cur = computed(() => STEPS[step.value]!)
const root = ref<HTMLElement | null>(null)
let io: IntersectionObserver | undefined
onMounted(() => {
  io = new IntersectionObserver(
    (es) => {
      for (const e of es) if (e.isIntersecting) step.value = Number((e.target as HTMLElement).dataset.step)
    },
    { rootMargin: '-48% 0px -48% 0px' },
  )
  root.value?.querySelectorAll('[data-step]').forEach((el) => io!.observe(el))
})
onBeforeUnmount(() => io?.disconnect())
</script>

<template>
  <div ref="root" class="dl" :class="`ink-${cur.ink}`" :style="{ ...APP_DARK, '--s0': cur.sky[0], '--s1': cur.sky[1] }">
    <div class="dl-sky" aria-hidden="true">
      <div v-for="(s, i) in STEPS" :key="i" class="dl-sky-l" :class="{ on: i === step }" :style="{ background: `linear-gradient(170deg, ${s.sky[0]}, ${s.sky[1]})` }" />
      <div class="dl-sun" :style="{ transform: `rotate(${-70 + step * 28}deg)` }"><i /></div>
    </div>

    <header class="dl-bar">
      <NuxtLink to="/welcome" class="dl-logo">dayline<span>{{ cur.t }}</span></NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="dl-btn dl-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="dl-hero">
      <p class="dl-k">AI coaching for endurance athletes</p>
      <h1>A coach for<br />every hour<br />of your day.</h1>
      <p class="dl-lede">Not a plan you print and forget. A coach that reads your watch at dawn, adjusts at breakfast, sends the session at lunch and reads it back by bedtime.</p>
      <p class="dl-scroll">Scroll through a Tuesday ↓</p>
    </section>

    <section class="dl-story">
      <div class="dl-steps">
        <div v-for="(s, i) in STEPS" :key="i" class="dl-step" :class="{ on: i === step }" :data-step="i">
          <p class="dl-time"><b>{{ s.t }}</b>{{ s.k }}</p>
          <h2>{{ s.h }}</h2>
          <p>{{ s.p }}</p>
        </div>
      </div>
      <div class="dl-stage">
        <div class="dl-stage-in">
          <div class="dl-phone" :class="{ back: step === 3 }">
            <LandingAppPhone :time="cur.t.replace(/^0/, '')" :tab="step === 1 ? 'coach' : step === 2 ? 'plan' : 'home'" :width="320">
              <Transition name="dl-scr" mode="out-in">
                <LandingAppHome v-if="step === 0" key="h0" phase="morning" />
                <div v-else-if="step === 1" key="c" class="dl-pad">
                  <p class="dl-scr-k">Coach</p>
                  <LandingAppChat event="lowhrv" />
                </div>
                <div v-else-if="step === 2" key="t" class="dl-pad">
                  <p class="dl-scr-k">Plan · today</p>
                  <LandingAppToday strained stack :vitals="false" />
                </div>
                <LandingAppHome v-else-if="step === 3" key="h3" phase="done" strained />
                <div v-else-if="step === 4" key="d" class="dl-pad">
                  <p class="dl-scr-k">Easy swim 2k</p>
                  <LandingAppDebrief title="Easy swim 2k" />
                </div>
                <div v-else key="s" class="dl-pad">
                  <p class="dl-scr-k">Health</p>
                  <LandingAppSleep />
                  <LandingAppRing class="dl-ring" :size="150" />
                </div>
              </Transition>
            </LandingAppPhone>
          </div>
          <div class="dl-watch" :class="{ in: step >= 2 && step <= 3, big: step === 3 }">
            <LandingAppWatch strained :size="200" :running="step === 3" :speed="60" />
          </div>
        </div>
      </div>
    </section>

    <section class="dl-end">
      <p class="dl-k">06:40, Wednesday</p>
      <h2>And tomorrow,<br />it starts again.</h2>
      <NuxtLink to="/register" class="dl-btn">Request access</NuxtLink>
      <p class="dl-fine">Running, cycling or triathlon · Garmin or intervals.icu · free during the beta</p>
    </section>

    <footer class="dl-foot">
      <span>Dayline · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.dl {
  --disp: 'Syne', 'Sora', sans-serif;
  --fg: #f6f1e6;
  --fg2: rgba(246, 241, 230, 0.75);
  position: relative;
  min-height: 100vh;
  color: var(--fg);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
  transition: color 0.8s;
}
.dl.ink-dark {
  --fg: #17130f;
  --fg2: rgba(23, 19, 15, 0.72);
}
.dl-sky {
  position: fixed;
  inset: 0;
  z-index: 0;
  background: #121426;
}
.dl-sky-l {
  position: absolute;
  inset: 0;
  opacity: 0;
  transition: opacity 1.2s;
}
.dl-sky-l.on {
  opacity: 1;
}
.dl-sun {
  position: absolute;
  left: 50%;
  bottom: -60vh;
  width: 0;
  height: 0;
  transition: transform 1.6s cubic-bezier(0.4, 0, 0.2, 1);
}
.dl-sun i {
  position: absolute;
  left: -60px;
  top: calc(-100vh - 60px);
  width: 120px;
  height: 120px;
  border-radius: 50%;
  background: radial-gradient(circle, #fff6e0 0, #ffd59a 40%, rgba(255, 200, 140, 0) 70%);
  filter: blur(2px);
}
.dl-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px clamp(16px, 4vw, 48px);
}
.dl-logo {
  display: inline-flex;
  align-items: baseline;
  gap: 10px;
  font-family: var(--disp);
  font-weight: 800;
  font-size: 22px;
  letter-spacing: -0.02em;
}
.dl-logo span {
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  font-size: 12px;
  opacity: 0.7;
}
.dl-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.dl-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--fg);
  color: #17130f;
  font-weight: 600;
  font-size: 15px;
  transition:
    background 0.8s,
    color 0.8s;
}
.ink-dark .dl-btn {
  color: #f6f1e6;
}
.dl-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.dl-hero,
.dl-story,
.dl-end,
.dl-foot {
  position: relative;
  z-index: 1;
}
.dl-hero {
  max-width: 1200px;
  min-height: 86vh;
  margin: 0 auto;
  padding: calc(8vh + 70px) clamp(16px, 4vw, 48px) 0;
}
.dl-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  opacity: 0.75;
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 800;
  letter-spacing: -0.035em;
  line-height: 0.95;
}
h1 {
  margin: 18px 0 26px;
  font-size: clamp(48px, 7vw, 104px);
}
.dl-lede {
  max-width: 560px;
  font-size: 18px;
  line-height: 1.6;
  color: var(--fg2);
}
.dl-scroll {
  margin-top: 50px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  animation: dl-bob 2s ease-in-out infinite;
}
@keyframes dl-bob {
  50% {
    transform: translateY(6px);
  }
}
.dl-story {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  max-width: 1200px;
  margin: 0 auto;
  padding: 0 clamp(16px, 4vw, 48px);
}
.dl-step {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  justify-content: center;
  max-width: 480px;
  opacity: 0.25;
  transition: opacity 0.6s;
}
.dl-step.on {
  opacity: 1;
}
.dl-time {
  display: flex;
  align-items: baseline;
  gap: 12px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
.dl-time b {
  font-family: var(--disp);
  font-size: 40px;
  letter-spacing: -0.02em;
}
.dl-step h2 {
  margin: 10px 0 16px;
  font-size: clamp(34px, 3.8vw, 54px);
}
.dl-step p:last-child {
  font-size: 16px;
  line-height: 1.65;
  color: var(--fg2);
}
.dl-stage {
  position: relative;
}
.dl-stage-in {
  position: sticky;
  top: 0;
  height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
}
.dl-phone {
  transition:
    transform 0.8s cubic-bezier(0.2, 0.8, 0.2, 1),
    filter 0.8s;
}
.dl-phone.back {
  transform: translateX(-60px) scale(0.86);
  filter: brightness(0.5) blur(1px);
}
.dl-pad {
  padding: 6px 14px 90px;
}
.dl-scr-k {
  margin: 4px 2px 10px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 22px;
  letter-spacing: -0.02em;
}
.dl-pad :deep(.ap-today),
.dl-pad :deep(.ap-db),
.dl-pad :deep(.ap-sl) {
  padding: 14px;
  border-radius: 18px;
}
.dl-pad :deep(.ap-db .nums) {
  gap: 2px;
}
.dl-pad :deep(.ap-chat .ln p) {
  font-size: 12px;
}
.dl-ring {
  margin: 12px auto 0;
}
.dl-watch {
  position: absolute;
  right: -10px;
  bottom: 16vh;
  opacity: 0;
  transform: translateY(40px) scale(0.6);
  transition:
    opacity 0.6s,
    transform 0.9s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.dl-watch.in {
  opacity: 1;
  transform: none;
}
.dl-watch.big {
  transform: translate(-90px, -14vh) scale(1.45);
}
.dl-scr-enter-active,
.dl-scr-leave-active {
  transition:
    opacity 0.35s,
    transform 0.35s;
}
.dl-scr-enter-from {
  opacity: 0;
  transform: translateY(14px);
}
.dl-scr-leave-to {
  opacity: 0;
  transform: translateY(-14px);
}
.dl-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 26vh 16px 18vh;
  text-align: center;
  color: #f6f1e6;
}
.dl-end h2 {
  margin: 12px 0 32px;
  font-size: clamp(44px, 7vw, 104px);
}
.dl-end .dl-btn {
  background: #f6f1e6;
  color: #17130f;
}
.dl-fine {
  margin-top: 18px;
  font-size: 13px;
  opacity: 0.7;
}
.dl-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid rgba(255, 255, 255, 0.12);
  font-size: 12px;
  color: rgba(246, 241, 230, 0.7);
}
.dl-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 900px) {
  .dl-story {
    grid-template-columns: minmax(0, 1fr);
  }
  .dl-stage {
    grid-row: 1;
    position: sticky;
    top: 0;
    z-index: 2;
    height: 0;
  }
  .dl-stage-in {
    position: absolute;
    top: 0;
    left: -16px;
    right: -16px;
    height: 470px;
    align-items: flex-start;
    padding-top: 14px;
    background: linear-gradient(var(--s0) 88%, transparent);
    transition: background 1s;
  }
  .dl-phone {
    transform: scale(0.6);
    transform-origin: 50% 0;
  }
  .dl-phone.back {
    transform: translateX(-40px) scale(0.5);
    transform-origin: 50% 0;
  }
  .dl-watch {
    right: 18px;
    bottom: auto;
    top: 230px;
  }
  .dl-watch :deep(.ap-w) {
    width: 120px !important;
    height: 120px !important;
    --u: 1.2px !important;
  }
  .dl-watch.big {
    transform: translate(-70px, -110px) scale(1.5);
  }
  .dl-step {
    min-height: 0;
    justify-content: flex-start;
    padding: 480px 0 30vh;
  }
  .dl-step h2 {
    font-size: 30px;
  }
}
@media (max-width: 560px) {
  .dl-bar nav a:first-child {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .dl-scroll {
    animation: none;
  }
}
</style>
