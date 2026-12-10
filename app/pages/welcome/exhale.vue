<script setup lang="ts">
/**
 * Landing design "Exhale", round 3: understanding first.
 *
 *   1. Hero: "Finally understand your training." beside the questions athletes
 *      ask of their data, each answered with a chart and a plain sentence
 *      (LandingAnswers), each linked to the Learn article behind the method.
 *   2. Numbers vs meaning: what the watch says, what TriPlan makes of it.
 *   3. Then the week: redrafted around what the data says and around life.
 *   4. A short list of what else is in the app, then the close.
 *
 * The aurora behind the hero warms up while the "Am I recovered?" answer is
 * open. Nothing here promises sending workouts to a Garmin watch: Garmin-only
 * athletes don't get that until Garmin approves the Training API.
 *
 * `?font=funnel|geist|bricolage` swaps the display face for comparison.
 */
import { DEMO_EVENTS, type DemoEvent } from '~/utils/landing-demo'
import { APP_DARK } from '~/utils/landing-app'
import type { AnswerKey } from '~/utils/landing-answers'

definePageMeta({ layout: false })

const FONTS = {
  funnel: { family: 'Funnel Display', css: 'Funnel+Display:wght@300..800' },
  geist: { family: 'Geist', css: 'Geist:wght@300..800' },
  bricolage: { family: 'Bricolage Grotesque', css: 'Bricolage+Grotesque:opsz,wght@12..96,300..800' },
} as const
const route = useRoute()
const font = computed(() => FONTS[(route.query.font as keyof typeof FONTS) in FONTS ? (route.query.font as keyof typeof FONTS) : 'funnel'])

useHead({
  title: 'TriPlan · Finally understand your training',
  meta: [{ name: 'description', content: 'TriPlan turns your Garmin data into clear answers: are you getting fitter, are you recovered, did that session work. Then it plans your week around them. Free during the beta.' }],
  link: computed(() => [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${font.value.css}&display=swap` },
  ]),
})

const question = ref<AnswerKey>('fitter')
const warm = computed(() => question.value === 'recovered')

/* aurora */
const canvas = ref<HTMLCanvasElement | null>(null)
let raf = 0
let onResize: (() => void) | undefined
function aurora(reduce: boolean) {
  const c = canvas.value
  if (!c) return
  const ctx = c.getContext('2d')!
  onResize = () => {
    c.width = Math.round(c.clientWidth / 3)
    c.height = Math.round(c.clientHeight / 3)
  }
  onResize()
  window.addEventListener('resize', onResize)
  const calm = [[47, 165, 138], [61, 127, 184], [88, 178, 120], [40, 90, 130]]
  const hot = [[232, 146, 56], [255, 110, 70], [196, 90, 70], [150, 70, 40]]
  let mix = 0
  let phase = 0
  let prev = performance.now()
  const blobs = [
    { x: 0.2, y: 0.3, r: 0.55, sx: 0.07, sy: 0.05 },
    { x: 0.8, y: 0.25, r: 0.5, sx: 0.05, sy: 0.08 },
    { x: 0.6, y: 0.85, r: 0.6, sx: 0.06, sy: 0.04 },
    { x: 0.1, y: 0.85, r: 0.45, sx: 0.04, sy: 0.07 },
  ]
  const frame = (now: number) => {
    const dt = Math.min(64, now - prev) / 1000
    prev = now
    mix += ((warm.value ? 1 : 0) - mix) * Math.min(1, dt * 1.2)
    phase += dt * (2 * Math.PI) * 0.1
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
      g.addColorStop(0, `rgba(${col.join(',')},${0.2 + breath * 0.1})`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, c.width, c.height)
    })
    ctx.globalCompositeOperation = 'source-over'
    if (!reduce) raf = requestAnimationFrame(frame)
  }
  frame(performance.now())
}

/* numbers vs meaning */
const MEANING = [
  { watch: 'HRV 52 ms', tag: 'Unbalanced', says: 'Three mornings under your own normal, since your biggest week of the block. Thursday’s intervals move to Saturday.' },
  { watch: '5:28 /km', tag: 'Avg HR 145', says: 'At this heart rate you ran 5:52 in May. That’s 24 seconds per kilometre of real fitness.' },
  { watch: 'Training effect 3.4', tag: 'Threshold', says: 'All three reps on target and the last one fastest. You’re ready for 4×1k next week.' },
] as const

/* week */
const event = ref<DemoEvent['key']>('lowhrv')
const accepted = ref(false)
watch(event, () => (accepted.value = false))
const trigger = computed(() => DEMO_EVENTS.find((e) => e.key === event.value)!.trigger)

/* the rest of the app, briefly */
const MORE = [
  { t: 'Race day, planned', d: 'Targets for your course, predicted splits and a fuel plan.' },
  { t: 'Workouts you can write', d: 'Type a session like a coach would. TriPlan checks it.' },
  { t: 'Friends', d: 'See each other’s sessions. Never each other’s health data.' },
  { t: '100+ explainers', d: 'Every number in the app links to what it means and the research behind it.', to: '/learn' },
] as const

onMounted(() => aurora(window.matchMedia('(prefers-reduced-motion: reduce)').matches))
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  if (onResize) window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div class="ex" :class="{ warm }" :style="[APP_DARK, { '--display': `'${font.family}', 'Sora', system-ui, sans-serif` }]">
    <header class="ex-bar">
      <NuxtLink to="/welcome" class="ex-logo"><i />TriPlan</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="ex-btn ex-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="ex-hero">
      <canvas ref="canvas" class="ex-aurora" aria-hidden="true" />
      <div class="ex-hero-copy">
        <h1>Finally understand <em>your training.</em></h1>
        <p class="ex-lede">TriPlan turns the numbers from your Garmin into answers: are you getting fitter, are you recovered, did that session work. Then it plans your week around them, and around your life.</p>
        <div class="ex-cta">
          <NuxtLink to="/register" class="ex-btn">Request access</NuxtLink>
          <span>Free during the beta</span>
        </div>
      </div>
      <LandingAnswers v-model="question" class="ex-answers" />
    </section>

    <section class="ex-sec">
      <h2>Your watch gives you numbers. <em>TriPlan tells you what they mean.</em></h2>
      <ul class="ex-mean">
        <li v-for="m in MEANING" :key="m.watch">
          <div class="ex-watch">
            <b>{{ m.watch }}</b>
            <span>{{ m.tag }}</span>
          </div>
          <span class="ex-arrow" aria-hidden="true">→</span>
          <p>{{ m.says }}</p>
        </li>
      </ul>
    </section>

    <section class="ex-sec">
      <h2>Then a week <em>that fits your life.</em></h2>
      <p class="ex-body">Every Sunday TriPlan drafts next week from what your data says. A bad night, a work trip, a crushed Thursday: tell it, and it redrafts with the rules a good coach uses. Nothing changes until you accept.</p>
      <div class="ex-evs" role="group" aria-label="What happened this week">
        <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" :aria-pressed="event === e.key" @click="event = e.key">{{ e.label }}</button>
      </div>
      <p class="ex-trigger">{{ trigger }}</p>
      <div class="ex-week">
        <LandingAppWeek :event="event" :ghosts="!accepted" class="ex-board" />
        <LandingAppChat :event="event" :accepted="accepted" class="ex-chat" @accept="accepted = true" />
      </div>
    </section>

    <section class="ex-sec">
      <h2>Also in TriPlan</h2>
      <ul class="ex-more">
        <li v-for="f in MORE" :key="f.t">
          <NuxtLink v-if="'to' in f" :to="f.to"><b>{{ f.t }} →</b></NuxtLink>
          <b v-else>{{ f.t }}</b>
          <p>{{ f.d }}</p>
        </li>
      </ul>
    </section>

    <section class="ex-end">
      <h2>See what your training <em>is really doing.</em></h2>
      <NuxtLink to="/register" class="ex-btn">Request access</NuxtLink>
    </section>

    <footer class="ex-foot">
      <span>© TriPlan</span>
      <nav><NuxtLink to="/learn">Learn</NuxtLink><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.ex {
  --hi: #5fd3b0;
  min-height: 100vh;
  background: #0b0a09;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.ex.warm {
  --hi: #f0a050;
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
  font-family: var(--display);
  font-weight: 600;
  font-size: 22px;
  letter-spacing: -0.02em;
}
.ex-logo i {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: radial-gradient(circle, #fff 0, var(--hi) 60%, transparent 70%);
  box-shadow: 0 0 18px var(--hi);
  transition: box-shadow 1.2s;
}
.ex-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.ex-btn {
  display: inline-flex;
  padding: 14px 26px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: #0b0a09;
  font-weight: 600;
  font-size: 16px;
  transition:
    transform 0.25s,
    box-shadow 0.25s;
}
.ex-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 10px 40px -8px var(--hi);
}
.ex-btn:focus-visible,
.ex-evs button:focus-visible,
.ex-more a:focus-visible {
  outline: 2px solid var(--hi);
  outline-offset: 3px;
}
.ex-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}

/* hero */
.ex-hero {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  align-items: center;
  gap: clamp(32px, 4vw, 64px);
  min-height: 100vh;
  padding: 120px clamp(16px, 5vw, 72px) 80px;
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
.ex-answers {
  position: relative;
  z-index: 2;
}
h1,
h2 {
  margin: 0;
  font-family: var(--display);
  font-weight: 600;
  letter-spacing: -0.035em;
  text-wrap: balance;
}
h1 {
  font-size: clamp(48px, 6.4vw, 96px);
  line-height: 0.98;
}
h2 {
  font-size: clamp(32px, 4vw, 56px);
  line-height: 1.04;
  max-width: 900px;
}
h1 em,
h2 em {
  display: block;
  font-style: normal;
  font-weight: 400;
  color: var(--hi);
  transition: color 1.2s;
}
.ex-lede {
  max-width: 520px;
  margin: 26px 0 34px;
  font-size: 18px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.ex-cta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
}
.ex-cta span {
  font-size: 15px;
  color: var(--ap-ink2);
}

/* sections */
.ex-sec {
  max-width: 1200px;
  margin: 0 auto;
  padding: 140px clamp(16px, 4vw, 40px) 0;
}
.ex-body {
  max-width: 640px;
  margin: 22px 0 0;
  font-size: 17px;
  line-height: 1.65;
  color: var(--ap-ink2);
}

/* numbers vs meaning */
.ex-mean {
  display: grid;
  gap: 0;
  margin: 48px 0 0;
  padding: 0;
  list-style: none;
  border-top: 1px solid var(--ap-line);
}
.ex-mean li {
  display: grid;
  grid-template-columns: 260px 40px minmax(0, 1fr);
  align-items: center;
  gap: 20px;
  padding: 30px 0;
  border-bottom: 1px solid var(--ap-line);
}
.ex-watch {
  display: grid;
  gap: 4px;
}
.ex-watch b {
  font-family: 'JetBrains Mono', monospace;
  font-weight: 500;
  font-size: 22px;
  color: var(--ap-mute);
}
.ex-watch span {
  font-size: 15px;
  color: var(--ap-mute);
}
.ex-arrow {
  font-size: 28px;
  color: var(--hi);
}
.ex-mean p {
  margin: 0;
  font-family: var(--display);
  font-size: clamp(20px, 2.1vw, 28px);
  line-height: 1.3;
  letter-spacing: -0.015em;
  text-wrap: pretty;
}

/* week */
.ex-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 34px;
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
}
.ex-trigger {
  margin: 16px 0 24px;
  font-size: 18px;
  color: var(--ap-ink2);
}
.ex-week {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 22px;
  align-items: center;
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

/* more */
.ex-more {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 32px;
  margin: 36px 0 0;
  padding: 26px 0 0;
  list-style: none;
  border-top: 1px solid var(--ap-line);
}
.ex-more b {
  font-family: var(--display);
  font-weight: 600;
  font-size: 21px;
  letter-spacing: -0.02em;
}
.ex-more a:hover b {
  color: var(--hi);
}
.ex-more p {
  margin: 8px 0 0;
  font-size: 15px;
  line-height: 1.55;
  color: var(--ap-ink2);
}

/* end */
.ex-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 34px;
  padding: 170px 16px 150px;
  text-align: center;
}
.ex-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid var(--ap-line);
  font-size: 13px;
  color: var(--ap-mute);
}
.ex-foot nav {
  display: flex;
  gap: 18px;
}

@media (max-width: 1080px) {
  .ex-more {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 960px) {
  .ex-hero {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
    padding-top: 100px;
  }
  .ex-week {
    grid-template-columns: minmax(0, 1fr);
  }
  .ex-mean li {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    padding: 24px 0;
  }
  .ex-arrow {
    display: none;
  }
}
@media (max-width: 560px) {
  .ex-bar nav a:not(.ex-btn) {
    display: none;
  }
  .ex-lede {
    font-size: 17px;
    margin: 20px 0 26px;
  }
  .ex-sec {
    padding-top: 100px;
  }
  .ex-more {
    grid-template-columns: minmax(0, 1fr);
    gap: 22px;
  }
  .ex-end {
    padding: 110px 16px 100px;
  }
}
</style>
