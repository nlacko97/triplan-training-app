<script setup lang="ts">
/**
 * Landing design 2, "Sundays" (generalist). The page is one day: the sky goes
 * from dawn to night as you scroll and a sun crosses it, then a moon. Morning:
 * a conversation with the coach reshapes the week. Afternoon: the session
 * debrief. Evening: sleep and recovery. Night: the invite.
 */
import { DEMO_EVENTS, DEMO_MODES, demoHrv, demoSleep, demoSession, polyline, weekChanges, type DemoEvent, type DemoMode } from '~/utils/landing-demo'

definePageMeta({ layout: false })
useHead({
  title: 'Sundays · Your week, figured out',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Young+Serif&family=Figtree:wght@400;500;600;700&display=swap' },
  ],
})

const mode = ref<DemoMode>('ride')
const event = ref<DemoEvent['key']>('planned')
const typing = ref(false)
const chatEvents = DEMO_EVENTS.slice(1)
const chatIdx = ref(0)
const ev = computed(() => DEMO_EVENTS.find((e) => e.key === event.value)!)
const changes = computed(() => weekChanges(mode.value, event.value))

/* scroll-driven sky */
const p = ref(0)
const skyStops = [
  [255, 214, 190, 255, 238, 220],
  [176, 215, 240, 236, 246, 250],
  [250, 170, 140, 120, 96, 150],
  [20, 26, 56, 8, 10, 26],
]
const sky = computed(() => {
  const x = p.value * (skyStops.length - 1)
  const i = Math.min(skyStops.length - 2, Math.floor(x))
  const f = x - i
  const a = skyStops[i]!
  const b = skyStops[i + 1]!
  const c = a.map((v, k) => Math.round(v + (b[k]! - v) * f))
  return `linear-gradient(180deg, rgb(${c[0]} ${c[1]} ${c[2]}), rgb(${c[3]} ${c[4]} ${c[5]}))`
})
const night = computed(() => p.value > 0.7)
const orb = computed(() => {
  const t = p.value < 0.7 ? p.value / 0.7 : (p.value - 0.7) / 0.3
  return { left: `${8 + t * 84}%`, top: `${62 - Math.sin(t * Math.PI) * 50}%` }
})

function onScroll() {
  const max = document.documentElement.scrollHeight - window.innerHeight
  p.value = max > 0 ? Math.min(1, window.scrollY / max) : 0
}

let chatTimer: ReturnType<typeof setTimeout> | undefined
function nextChat() {
  const e = chatEvents[chatIdx.value % chatEvents.length]!
  event.value = 'planned'
  typing.value = true
  chatTimer = setTimeout(() => {
    typing.value = false
    event.value = e.key
    chatIdx.value++
    chatTimer = setTimeout(nextChat, 5200)
  }, 1500)
}
function pick(k: DemoEvent['key']) {
  clearTimeout(chatTimer)
  typing.value = false
  event.value = k
}

/* analysis */
const session = demoSession()
const hrLine = polyline(session.map((s) => s.hr), 600, 120, 90, 190)
const sleep = demoSleep()
const sleepPath = (() => {
  const w = 600 / sleep.length
  return sleep.map((s, i) => `${i === 0 ? 'M' : 'L'}${(i * w).toFixed(1)},${(s * 34 + 6).toFixed(1)} H${((i + 1) * w).toFixed(1)}`).join(' ')
})()
const hrv = demoHrv().slice(-21)
const stars = Array.from({ length: 70 }, (_, i) => ({ x: (i * 37) % 100, y: (i * 53) % 60, d: (i % 7) * 0.4, s: 1 + (i % 3) }))

const seen = reactive<Record<string, boolean>>({})
let io: IntersectionObserver | undefined
onMounted(() => {
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
  io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (seen[(e.target as HTMLElement).dataset.s!] = true)), { threshold: 0.3 })
  document.querySelectorAll<HTMLElement>('[data-s]').forEach((n) => io!.observe(n))
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) chatTimer = setTimeout(nextChat, 1400)
})
onBeforeUnmount(() => {
  clearTimeout(chatTimer)
  io?.disconnect()
  window.removeEventListener('scroll', onScroll)
})
</script>

<template>
  <div class="su" :class="{ night }">
    <div class="su-sky" :style="{ background: sky }" aria-hidden="true">
      <div class="su-stars" :style="{ opacity: night ? 1 : 0 }">
        <i v-for="(s, i) in stars" :key="i" :style="{ left: s.x + '%', top: s.y + '%', width: s.s + 'px', height: s.s + 'px', animationDelay: s.d + 's' }" />
      </div>
      <div class="su-orb" :class="{ moon: night }" :style="orb" />
    </div>

    <header class="su-bar">
      <NuxtLink to="/welcome" class="su-logo">Sundays</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="su-btn su-btn--sm">Join the beta</NuxtLink>
      </nav>
    </header>

    <!-- morning -->
    <section class="su-hero">
      <p class="su-time">07:40 · Sunday</p>
      <h1>Your week,<br /><em>figured out</em><br />by coffee.</h1>
      <p class="su-lede">An AI coach for runners, cyclists and triathletes. It reads your watch, listens to your week, and plans around it, every Sunday and whenever life changes.</p>
      <div class="su-modes">
        <button v-for="m in DEMO_MODES" :key="m.key" :class="{ on: mode === m.key }" @click="mode = m.key">{{ m.label }}</button>
      </div>

      <div class="su-chat">
        <div class="su-msgs">
          <Transition name="su-pop" mode="out-in">
            <div v-if="event !== 'planned'" :key="event" class="su-msg su-msg--me">{{ ev.trigger.replace(/[“”]/g, '') }}</div>
            <div v-else class="su-msg su-msg--me su-msg--ghost">Tell your coach what’s coming up this week…</div>
          </Transition>
          <div v-if="typing" class="su-msg su-msg--coach su-typing"><i /><i /><i /></div>
          <Transition name="su-pop">
            <div v-if="!typing && changes.length" :key="mode + event" class="su-msg su-msg--coach">
              <p v-for="c in changes" :key="c">{{ c }}</p>
            </div>
          </Transition>
        </div>
        <div class="su-week">
          <LandingWeekBoard :mode="mode" :event="event" :rows-below="560" />
        </div>
        <div class="su-quick">
          <span>Try:</span>
          <button v-for="e in chatEvents" :key="e.key" :class="{ on: event === e.key }" @click="pick(e.key)">{{ e.label }}</button>
        </div>
      </div>
    </section>

    <!-- afternoon -->
    <section class="su-sec" data-s="a" :class="{ in: seen.a }">
      <p class="su-time">16:20 · after your ride</p>
      <h2>A debrief that<br /><em>actually read it.</em></h2>
      <div class="su-card su-debrief">
        <div class="su-debrief-head">
          <b>Threshold 3 × 12′</b>
          <span>1h10 · 235 W · avg HR 148</span>
        </div>
        <svg viewBox="0 0 600 120" class="su-hr" preserveAspectRatio="none"><polyline :points="hrLine" pathLength="1" /></svg>
        <p class="su-say">“All three reps on target. Heart rate crept 4 bpm on the last one, normal after a short night. You’re ready for 3 × 15′ next week.”</p>
        <div class="su-feel">
          <span>How did it feel?</span>
          <i v-for="n in 5" :key="n" :class="{ on: n === 3 }">{{ ['😌', '🙂', '😤', '😫', '🥵'][n - 1] }}</i>
        </div>
      </div>
    </section>

    <!-- evening -->
    <section class="su-sec" data-s="h" :class="{ in: seen.h }">
      <p class="su-time">22:50 · winding down</p>
      <h2>It watches how<br /><em>you recover.</em></h2>
      <div class="su-pair">
        <div class="su-card">
          <span class="su-label">Last night · 7h 20</span>
          <svg viewBox="0 0 600 120" class="su-sleep" preserveAspectRatio="none"><path :d="sleepPath" pathLength="1" /></svg>
          <div class="su-legend"><span>Awake</span><span>REM</span><span>Light</span><span>Deep</span></div>
        </div>
        <div class="su-card">
          <span class="su-label">HRV · last 3 weeks vs your normal</span>
          <div class="su-bars">
            <i v-for="(h, i) in hrv" :key="i" :class="{ low: i >= hrv.length - 3 }" :style="{ height: ((h.hrv - 40) / 40) * 100 + '%', transitionDelay: i * 0.03 + 's' }" />
          </div>
          <p class="su-small">Three low mornings in a row, so Tuesday’s intervals become an easy hour.</p>
        </div>
      </div>
    </section>

    <!-- night -->
    <section class="su-end">
      <h2>Sleep on it.<br /><em>We’ll plan it.</em></h2>
      <p>A small, invite-only beta for endurance athletes with a Garmin.</p>
      <NuxtLink to="/register" class="su-btn">Join the beta</NuxtLink>
    </section>

    <footer class="su-foot">
      <span>© {{ new Date().getFullYear() }} Sundays</span>
      <nav>
        <NuxtLink to="/privacy">Privacy</NuxtLink>
        <NuxtLink to="/terms">Terms</NuxtLink>
        <NuxtLink to="/legal">Company</NuxtLink>
      </nav>
    </footer>
  </div>
</template>

<style scoped>
.su {
  --ink: 38 30 28;
  --soft: 98 84 78;
  --card: 255 252 248;
  --hot: 232 93 58;
  --swim: 64 132 196;
  --bike: 72 160 110;
  --run: 232 93 58;
  position: relative;
  color: rgb(var(--ink));
  font-family: 'Figtree', system-ui, sans-serif;
  overflow-x: clip;
  min-height: 100dvh;
  transition: color 0.6s;
}
.su.night {
  --ink: 240 236 228;
  --soft: 180 176 196;
  --card: 30 34 64;
}
.su :where(h1, h2, .su-logo) {
  font-family: 'Young Serif', Georgia, serif;
  font-weight: 400;
}
.su :where(h1, h2) em {
  color: rgb(var(--hot));
}
.su-sky {
  position: fixed;
  inset: 0;
  z-index: 0;
  transition: background 0.3s linear;
}
.su-stars i {
  position: absolute;
  border-radius: 50%;
  background: white;
  animation: su-twinkle 2.6s ease-in-out infinite alternate;
}
.su-stars {
  position: absolute;
  inset: 0;
  transition: opacity 1.2s;
}
.su-orb {
  position: absolute;
  width: clamp(90px, 14vw, 180px);
  aspect-ratio: 1;
  translate: -50% -50%;
  border-radius: 50%;
  background: radial-gradient(circle at 40% 40%, rgb(255 236 180), rgb(255 170 90));
  box-shadow: 0 0 120px 40px rgb(255 190 120 / 0.55);
  transition:
    background 1s,
    box-shadow 1s;
}
.su-orb.moon {
  background: radial-gradient(circle at 35% 35%, rgb(250 248 240), rgb(200 204 220));
  box-shadow: 0 0 90px 20px rgb(200 210 255 / 0.25);
}
.su > :not(.su-sky) {
  position: relative;
  z-index: 1;
}

.su-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px clamp(16px, 5vw, 64px);
}
.su-logo {
  font-size: 26px;
}
.su-bar nav {
  display: flex;
  gap: 18px;
  align-items: center;
  font-weight: 600;
  font-size: 15px;
}
.su-btn {
  display: inline-block;
  padding: 16px 26px;
  border-radius: 999px;
  background: rgb(var(--ink));
  color: rgb(var(--card));
  font-weight: 700;
  transition: transform 0.25s;
}
.su-btn:hover {
  transform: translateY(-2px) scale(1.02);
}
.su-btn--sm {
  padding: 10px 18px;
  font-size: 14px;
}

.su-hero,
.su-sec,
.su-end {
  padding: clamp(40px, 8vw, 110px) clamp(16px, 5vw, 64px);
  max-width: 1180px;
  margin-inline: auto;
}
.su-time {
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: rgb(var(--soft));
}
.su h1 {
  font-size: clamp(3.4rem, 9vw, 8rem);
  line-height: 0.95;
  margin: 18px 0 24px;
  animation: su-rise 1s both;
}
.su-lede {
  font-size: 19px;
  line-height: 1.55;
  max-width: 36ch;
  animation: su-rise 1s 0.15s both;
}
.su-modes {
  display: inline-flex;
  gap: 6px;
  margin-top: 26px;
  padding: 5px;
  border-radius: 999px;
  background: rgb(var(--card) / 0.6);
  backdrop-filter: blur(10px);
}
.su-modes button,
.su-quick button {
  padding: 9px 16px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 14px;
  transition: background 0.25s;
}
.su-modes button.on,
.su-quick button.on {
  background: rgb(var(--ink));
  color: rgb(var(--card));
}

.su-chat {
  display: grid;
  gap: 18px;
  margin-top: 40px;
  padding: clamp(16px, 3vw, 28px);
  border-radius: 32px;
  background: rgb(var(--card) / 0.72);
  backdrop-filter: blur(16px);
  box-shadow: 0 30px 80px -40px rgb(60 30 20 / 0.5);
}
.su-msgs {
  display: grid;
  gap: 10px;
  min-height: 150px;
  align-content: start;
}
.su-msg {
  max-width: min(520px, 92%);
  padding: 14px 18px;
  border-radius: 22px;
  font-size: 16px;
  line-height: 1.45;
}
.su-msg--me {
  justify-self: end;
  background: rgb(var(--ink));
  color: rgb(var(--card));
  border-bottom-right-radius: 6px;
}
.su-msg--ghost {
  opacity: 0.35;
}
.su-msg--coach {
  justify-self: start;
  background: white;
  color: rgb(38 30 28);
  border-bottom-left-radius: 6px;
}
.su-msg--coach p + p {
  margin-top: 6px;
}
.su-typing {
  display: flex;
  gap: 5px;
}
.su-typing i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: rgb(var(--soft));
  animation: su-dot 1s infinite;
}
.su-typing i:nth-child(2) {
  animation-delay: 0.15s;
}
.su-typing i:nth-child(3) {
  animation-delay: 0.3s;
}
.su-week :deep(.wb-dl) {
  font-weight: 700;
  color: rgb(var(--soft));
}
.su-week :deep(.wb-day.blocked) {
  background: rgb(var(--hot) / 0.1);
  border-radius: 14px;
}
.su-week :deep(.wb-s) {
  border-radius: 14px;
  color: white;
  background: rgb(var(--run));
  box-shadow: 0 6px 16px -10px rgb(0 0 0 / 0.5);
}
.su-week :deep(.wb-s[data-sport='swim']) {
  background: rgb(var(--swim));
}
.su-week :deep(.wb-s[data-sport='bike']) {
  background: rgb(var(--bike));
}
.su-week :deep(.wb-s[data-sport='strength']) {
  background: rgb(120 110 104);
}
.su-week :deep(.wb-s.changed) {
  box-shadow:
    0 0 0 3px rgb(var(--card)),
    0 0 0 5px rgb(var(--hot));
}
.su-quick {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  font-size: 14px;
  color: rgb(var(--soft));
}
.su-pop-enter-active,
.su-pop-leave-active {
  transition: all 0.4s cubic-bezier(0.3, 1.4, 0.5, 1);
}
.su-pop-enter-from {
  opacity: 0;
  transform: translateY(14px) scale(0.96);
}
.su-pop-leave-to {
  opacity: 0;
}

.su h2 {
  font-size: clamp(2.6rem, 6vw, 5.4rem);
  line-height: 0.98;
  margin: 14px 0 32px;
}
.su-card {
  padding: 24px;
  border-radius: 28px;
  background: rgb(var(--card) / 0.78);
  backdrop-filter: blur(16px);
  box-shadow: 0 30px 70px -40px rgb(0 0 0 / 0.5);
  opacity: 0;
  transform: translateY(40px);
  transition: all 0.9s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.su-sec.in .su-card {
  opacity: 1;
  transform: none;
}
.su-debrief {
  max-width: 680px;
}
.su-debrief-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
}
.su-debrief-head b {
  font-size: 20px;
}
.su-debrief-head span,
.su-label,
.su-small {
  color: rgb(var(--soft));
  font-size: 14px;
}
.su-hr {
  width: 100%;
  height: 110px;
  margin: 16px 0;
}
.su-hr polyline,
.su-sleep path {
  fill: none;
  stroke: rgb(var(--hot));
  stroke-width: 2.5;
  vector-effect: non-scaling-stroke;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  transition: stroke-dashoffset 2.4s 0.3s cubic-bezier(0.6, 0, 0.3, 1);
}
.su-sec.in .su-hr polyline,
.su-sec.in .su-sleep path {
  stroke-dashoffset: 0;
}
.su-say {
  font-family: 'Young Serif', serif;
  font-size: 20px;
  line-height: 1.4;
}
.su-feel {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 18px;
  font-size: 14px;
  color: rgb(var(--soft));
}
.su-feel i {
  font-style: normal;
  font-size: 22px;
  opacity: 0.35;
  transition: transform 0.3s;
}
.su-feel i.on {
  opacity: 1;
  transform: scale(1.3);
}
.su-pair {
  display: grid;
  gap: 18px;
}
@media (min-width: 900px) {
  .su-pair {
    grid-template-columns: 1fr 1fr;
  }
  .su-pair .su-card:nth-child(2) {
    transition-delay: 0.15s;
  }
}
.su-sleep {
  width: 100%;
  height: 120px;
  margin-top: 14px;
}
.su-sleep path {
  stroke: rgb(140 150 255);
}
.su-legend {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  font-size: 12px;
  color: rgb(var(--soft));
}
.su-bars {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 130px;
  margin: 14px 0;
}
.su-bars i {
  flex: 1;
  border-radius: 6px 6px 2px 2px;
  background: rgb(var(--soft) / 0.6);
  transform: scaleY(0);
  transform-origin: bottom;
  transition: transform 0.7s cubic-bezier(0.3, 1.3, 0.5, 1);
}
.su-bars i.low {
  background: rgb(var(--hot));
}
.su-sec.in .su-bars i {
  transform: none;
}
.su-end {
  text-align: center;
  padding-block: clamp(100px, 16vw, 200px);
}
.su-end p {
  margin: 0 auto 30px;
  color: rgb(var(--soft));
  font-size: 18px;
}
.su-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 22px clamp(16px, 5vw, 64px);
  font-size: 13px;
  color: rgb(var(--soft));
}
.su-foot nav {
  display: flex;
  gap: 18px;
}
@keyframes su-rise {
  from {
    opacity: 0;
    transform: translateY(30px);
  }
}
@keyframes su-dot {
  50% {
    transform: translateY(-5px);
    opacity: 0.4;
  }
}
@keyframes su-twinkle {
  to {
    opacity: 0.2;
  }
}
@media (prefers-reduced-motion: reduce) {
  .su *,
  .su *::before {
    animation: none !important;
    transition: none !important;
  }
}
</style>
