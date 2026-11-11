<script setup lang="ts">
/**
 * Feature page, version B: "The tour" (app look, follows light/dark). A phone
 * stays pinned while nine chapters scroll past; each chapter says what you
 * get out of a feature and the phone switches to that screen. Then a week
 * with the app, day by day, and the three steps to start. On narrow screens
 * every chapter carries its own phone.
 */
import { APP_DARK, APP_LIGHT } from '~/utils/landing-app'

definePageMeta({ layout: false })

const toCss = (p: Record<string, string>) => Object.entries(p).map(([k, v]) => `${k}:${v}`).join(';')
useHead({
  title: 'Tour · What TriPlan does for you',
  style: [
    {
      innerHTML: `.tour-pal{${toCss(APP_LIGHT)};--pg:#efece4}.tour-pal.dark{${toCss(APP_DARK)};--pg:#0b0a09}@media (prefers-color-scheme: dark){.tour-pal.auto{${toCss(APP_DARK)};--pg:#0b0a09}}`,
    },
  ],
})

type Ch = { id: string; k: string; h: string; get: string; body: string; tab: 'home' | 'plan' | 'coach' | 'calendar' | 'stats'; time: string }
const CH: Ch[] = [
  { id: 'home', k: 'Every morning', tab: 'home', time: '6:40', h: 'Open it and know what today is.', get: 'No more deciding on the doorstep.', body: 'Today’s session, how ready you are for it, and anything waiting for you: a draft to review, a session to rate.' },
  { id: 'ready', k: 'Recovery', tab: 'plan', time: '6:42', h: 'A rough night changes the plan. With your OK.', get: 'Fewer sessions that dig a hole.', body: 'HRV against your own 60-day normal, sleep, resting HR and Body Battery. When they sag, the hard session moves and an easy one takes its place.' },
  { id: 'coach', k: 'Coach', tab: 'coach', time: '7:10', h: 'Ask. It answers with your numbers.', get: 'A coach awake at 6 a.m.', body: 'It reads your sessions and plan through tools. Changes come as cards you apply, and undo with one tap.' },
  { id: 'week', k: 'The week', tab: 'plan', time: '18:00', h: 'Next week, drafted every Sunday.', get: 'A plan that keeps up with your life.', body: 'The week you had, reviewed. The next one drafted with a line on why: your notes, your recovery, your block. Nothing changes until you accept.' },
  { id: 'watch', k: 'On your wrist', tab: 'plan', time: '17:40', h: 'Send it to your watch.', get: 'Targets on your wrist, not in your head.', body: 'Every planned session carries its structure and targets in pace, watts or heart rate. One tap puts it on your Garmin.' },
  { id: 'debrief', k: 'After', tab: 'home', time: '19:05', h: 'Every session, read back in two lines.', get: 'Know if it worked, not just that it happened.', body: 'The coach finds the reps, checks them against the plan and asks how it felt. Your answer goes into what it knows about you.' },
  { id: 'progress', k: 'Progress', tab: 'stats', time: '21:00', h: 'Watch fitness build, records fall.', get: 'Proof that the work is working.', body: 'Fitness and fatigue across the season, bests found in your files, run form judged at your usual pace.' },
  { id: 'friends', k: 'Friends', tab: 'home', time: '21:30', h: 'Reactions from people who get it.', get: 'Company, without oversharing.', body: 'Friends see your sessions, never your heart rate, HRV, sleep or map. Plan a session together and each of you gets your own paces.' },
  { id: 'wrapped', k: 'Your season', tab: 'stats', time: '31 Dec', h: 'And at the end, your season wrapped.', get: 'A year worth sharing.', body: 'Hours, records, your longest week, as a story to swipe and share. Built from your numbers, never your health data.' },
]

const WEEK = [
  ['Mon', 'Morning check: good to go. Swim as planned.', 'var(--ap-swim)'],
  ['Tue', 'Rough night. Threshold run swaps to an easy swim.', 'var(--ap-warn)'],
  ['Wed', 'The run, sent to your watch with its targets.', 'var(--ap-run)'],
  ['Thu', 'Track with Maya, each at your own pace.', 'var(--ap-run)'],
  ['Fri', 'Debrief: “held together, ready for more”.', 'var(--ap-pos)'],
  ['Sat', 'Long ride. A Fire and two Nods.', 'var(--ap-bike)'],
  ['Sun', '18:00: next week, drafted.', 'var(--ap-accent)'],
] as const

const STEPS = [
  ['Connect', 'Garmin or intervals.icu. Optionally drop in a Garmin export zip for years of history.'],
  ['Tell it', 'Your race, your hours, your sports. It asks for any test it needs.'],
  ['Train', 'Your first week is drafted. Accept it, and go.'],
] as const

const theme = ref<'auto' | 'light' | 'dark'>('auto')
const active = ref(0)
const wide = ref(true)
const chs = ref<HTMLElement[]>([])
let io: IntersectionObserver | undefined
let mq: MediaQueryList | undefined
const onMq = () => (wide.value = !!mq?.matches)
onMounted(() => {
  mq = window.matchMedia('(min-width: 960px)')
  mq.addEventListener('change', onMq)
  onMq()
  io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (active.value = Number((e.target as HTMLElement).dataset.i))), { rootMargin: '-45% 0px -50% 0px' })
  chs.value.forEach((el) => io!.observe(el))
})
onBeforeUnmount(() => {
  io?.disconnect()
  mq?.removeEventListener('change', onMq)
})
const cur = computed(() => CH[active.value]!)
</script>

<template>
  <div class="tour-pal tr" :class="theme">
    <header class="tr-bar">
      <NuxtLink to="/welcome" class="tr-logo"><i />TriPlan</NuxtLink>
      <nav>
        <button class="tr-theme" :aria-label="`Theme: ${theme}`" @click="theme = theme === 'auto' ? 'dark' : theme === 'dark' ? 'light' : 'auto'">{{ theme === 'auto' ? 'Auto' : theme === 'dark' ? 'Dark' : 'Light' }}</button>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="tr-btn tr-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="tr-hero">
      <p class="tr-k">The tour</p>
      <h1>What TriPlan <em>does for you,</em> one screen at a time.</h1>
      <p class="tr-lede">Nine things you get, from the first morning to the end of the season. Everything on the phone is the app as it is today.</p>
      <div class="tr-dots">
        <a v-for="(c, i) in CH" :key="c.id" :href="`#t-${c.id}`"><i>{{ i + 1 }}</i>{{ c.k }}</a>
      </div>
    </section>

    <div class="tr-body">
      <ol class="tr-chs">
        <li v-for="(c, i) in CH" :id="`t-${c.id}`" :key="c.id" ref="chs" :data-i="i" class="tr-ch" :class="{ on: active === i }">
          <p class="tr-k"><b>{{ String(i + 1).padStart(2, '0') }}</b>{{ c.k }}</p>
          <h2>{{ c.h }}</h2>
          <p class="tr-get"><i>You get</i>{{ c.get }}</p>
          <p class="tr-p">{{ c.body }}</p>
          <div v-if="!wide" class="tr-inline">
            <LandingAppPhone :time="c.time" :tab="c.tab" :width="300">
              <TourScreen :id="c.id" />
            </LandingAppPhone>
          </div>
        </li>
      </ol>
      <div v-if="wide" class="tr-stage">
        <div class="tr-stage-in">
          <div class="tr-glow" :class="cur.id" />
          <LandingAppPhone :time="cur.time" :tab="cur.tab" :width="330">
            <Transition name="tr-scr" mode="out-in">
              <div :key="cur.id" class="tr-scr"><TourScreen :id="cur.id" /></div>
            </Transition>
          </LandingAppPhone>
          <Transition name="tr-pop">
            <div v-if="cur.id === 'watch'" class="tr-watch"><LandingAppWatch :size="190" :speed="50" /></div>
          </Transition>
          <p class="tr-cap"><b>{{ String(active + 1).padStart(2, '0') }}/{{ CH.length }}</b>{{ cur.get }}</p>
        </div>
      </div>
    </div>

    <section class="tr-sec">
      <LandingReveal class="tr-sh">
        <p class="tr-k">Put together</p>
        <h2>A week with TriPlan.</h2>
      </LandingReveal>
      <div class="tr-week">
        <LandingReveal v-for="(d, i) in WEEK" :key="d[0]" class="tr-day" :style="{ '--sc': d[2], transitionDelay: `${i * 0.06}s` }">
          <b>{{ d[0] }}</b>
          <p>{{ d[1] }}</p>
        </LandingReveal>
      </div>
    </section>

    <section class="tr-sec">
      <LandingReveal class="tr-sh">
        <p class="tr-k">Getting started</p>
        <h2>Three steps. About five minutes.</h2>
      </LandingReveal>
      <div class="tr-steps">
        <LandingReveal v-for="(s, i) in STEPS" :key="s[0]" class="tr-step" :style="{ transitionDelay: `${i * 0.1}s` }">
          <i>{{ i + 1 }}</i>
          <b>{{ s[0] }}</b>
          <p>{{ s[1] }}</p>
        </LandingReveal>
      </div>
    </section>

    <section class="tr-end">
      <h2>Start the tour <em>for real.</em></h2>
      <NuxtLink to="/register" class="tr-btn">Request access</NuxtLink>
      <small>Free during the beta · runners, cyclists, triathletes</small>
    </section>

    <footer class="tr-foot">
      <span>TriPlan</span>
      <nav><NuxtLink to="/welcome/features">All features</NuxtLink><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink></nav>
    </footer>
  </div>
</template>

<script lang="ts">
/** One phone screen per chapter, built from the landing app components. */
import Home from '~/components/landing/app/Home.vue'
import Today from '~/components/landing/app/Today.vue'
import Proposal from '~/components/landing/app/Proposal.vue'
import Sunday from '~/components/landing/app/Sunday.vue'
import Debrief from '~/components/landing/app/Debrief.vue'
import Fitness from '~/components/landing/app/Fitness.vue'
import Record from '~/components/landing/app/Record.vue'
import Friends from '~/components/landing/app/Friends.vue'
import Wrapped from '~/components/landing/app/Wrapped.vue'
import Ring from '~/components/landing/app/Ring.vue'
import { RECORDS as RECS } from '~/utils/landing-app'
const TourScreen = defineComponent({
  props: { id: { type: String, required: true } },
  setup(props) {
    const k = (t: string) => h('p', { class: 'tr-scr-k' }, t)
    return () => {
      switch (props.id) {
        case 'home':
          return h(Home)
        case 'ready':
          return h('div', { class: 'tr-pad' }, [k('Plan · today'), h('div', { class: 'tr-ring' }, [h(Ring, { strained: true, size: 130 })]), h(Today, { strained: true, stack: true, vitals: false })])
        case 'coach':
          return h('div', { class: 'tr-pad' }, [k('Coach'), h(Proposal)])
        case 'week':
          return h('div', { class: 'tr-pad' }, [k('Plan'), h(Sunday)])
        case 'watch':
          return h('div', { class: 'tr-pad' }, [k('Plan · today'), h(Today, { stack: true, vitals: false })])
        case 'debrief':
          return h('div', { class: 'tr-pad' }, [k('Activity'), h(Debrief, { title: 'Threshold 3×1k' })])
        case 'progress':
          return h('div', { class: 'tr-pad' }, [k('Stats'), h(Fitness, { height: 130 }), h(Record, { rec: RECS[1]! })])
        case 'friends':
          return h('div', { class: 'tr-pad' }, [h(Friends, { count: 2 })])
        default:
          return h('div', { class: 'tr-pad tr-wr' }, [h(Wrapped, { width: 270 })])
      }
    }
  },
})
</script>

<style scoped>
.tr {
  min-height: 100vh;
  background: var(--pg);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
  transition:
    background 0.4s,
    color 0.4s;
}
.tr-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px clamp(16px, 3vw, 40px);
}
.tr-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 22px;
  letter-spacing: -0.02em;
}
.tr-logo i {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: conic-gradient(var(--ap-swim) 0 33%, var(--ap-bike) 0 66%, var(--ap-run) 0);
}
.tr-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.tr-theme {
  padding: 6px 12px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--ap-mute);
}
.tr-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--ap-accent);
  color: #fff;
  font-weight: 600;
  font-size: 15px;
  transition: transform 0.2s;
}
.tr-btn:hover {
  transform: translateY(-2px);
}
.tr-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.tr-k {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.tr-k b {
  font-family: 'Anybody', sans-serif;
  font-size: 18px;
  letter-spacing: 0;
  color: var(--ap-accent);
}
h1,
h2 {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 85;
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1;
}
h1 em,
h2 em {
  font-style: normal;
  color: var(--ap-accent);
}
.tr-hero {
  max-width: 1000px;
  margin: 0 auto;
  padding: 80px clamp(16px, 3vw, 40px) 40px;
  text-align: center;
}
.tr-hero .tr-k {
  justify-content: center;
}
h1 {
  margin: 18px 0 20px;
  font-size: clamp(40px, 6vw, 84px);
}
.tr-lede {
  max-width: 560px;
  margin: 0 auto;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.tr-dots {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 34px;
}
.tr-dots a {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px 7px 7px;
  border-radius: 99px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  font-size: 13px;
  color: var(--ap-ink2);
}
.tr-dots i {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--ap-bg);
  font-style: normal;
  font-size: 11px;
  font-weight: 700;
}

.tr-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 40px;
  max-width: 1200px;
  margin: 0 auto;
  padding: 0 clamp(16px, 3vw, 40px);
}
.tr-chs {
  margin: 0;
  padding: 0;
  list-style: none;
}
.tr-ch {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-height: 88vh;
  max-width: 500px;
  opacity: 0.3;
  transition: opacity 0.5s;
  scroll-margin-top: 10vh;
}
.tr-ch.on {
  opacity: 1;
}
.tr-ch h2 {
  margin: 14px 0 18px;
  font-size: clamp(32px, 3.6vw, 52px);
}
.tr-get {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0 0 16px;
  padding-left: 14px;
  border-left: 3px solid var(--ap-accent);
  font-family: 'Anybody', sans-serif;
  font-weight: 700;
  font-size: 20px;
  letter-spacing: -0.01em;
}
.tr-get i {
  font-style: normal;
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-accent);
}
.tr-p {
  margin: 0;
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.tr-stage {
  position: relative;
}
.tr-stage-in {
  position: sticky;
  top: 0;
  height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 18px;
}
.tr-glow {
  position: absolute;
  inset: 15% 5%;
  border-radius: 50%;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--ap-accent) 22%, transparent), transparent);
  filter: blur(30px);
  transition: background 0.8s;
}
.tr-glow.ready,
.tr-glow.week {
  background: radial-gradient(closest-side, color-mix(in srgb, var(--ap-warn) 26%, transparent), transparent);
}
.tr-glow.home,
.tr-glow.friends {
  background: radial-gradient(closest-side, color-mix(in srgb, var(--ap-swim) 26%, transparent), transparent);
}
.tr-glow.progress,
.tr-glow.debrief {
  background: radial-gradient(closest-side, color-mix(in srgb, var(--ap-pos) 24%, transparent), transparent);
}
.tr-stage-in > :not(.tr-glow) {
  position: relative;
}
.tr-stage-in :deep(.ap-ph) {
  transform-origin: center;
}
@media (max-height: 860px) {
  .tr-stage-in :deep(.ap-ph) {
    transform: scale(0.84);
    margin: -58px 0;
  }
}
@media (max-height: 740px) {
  .tr-stage-in :deep(.ap-ph) {
    transform: scale(0.7);
    margin: -108px 0;
  }
}
.tr-watch {
  position: absolute !important;
  right: -10px;
  bottom: 18%;
  filter: drop-shadow(0 30px 40px rgba(0, 0, 0, 0.5));
}
.tr-cap {
  display: flex;
  gap: 12px;
  margin: 0;
  font-size: 14px;
  color: var(--ap-ink2);
}
.tr-cap b {
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  color: var(--ap-mute);
}
.tr-scr {
  height: 100%;
}
.tr-scr-enter-active,
.tr-scr-leave-active {
  transition:
    opacity 0.3s,
    transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.tr-scr-enter-from {
  opacity: 0;
  transform: translateY(24px);
}
.tr-scr-leave-to {
  opacity: 0;
  transform: translateY(-16px);
}
.tr-pop-enter-active,
.tr-pop-leave-active {
  transition:
    opacity 0.4s,
    transform 0.5s cubic-bezier(0.3, 1.4, 0.5, 1);
}
.tr-pop-enter-from,
.tr-pop-leave-to {
  opacity: 0;
  transform: translateX(-40px) scale(0.7);
}
:deep(.tr-pad) {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 4px 10px 90px;
}
:deep(.tr-scr-k) {
  margin: 4px 6px 0;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 22px;
  letter-spacing: -0.02em;
}
:deep(.tr-ring) {
  display: flex;
  justify-content: center;
}
:deep(.tr-wr) {
  align-items: center;
  padding-top: 12px;
}
:deep(.tr-pad .ap-today),
:deep(.tr-pad .ap-db),
:deep(.tr-pad .ap-fit),
:deep(.tr-pad .ap-sun),
:deep(.tr-pad .ap-fr) {
  padding: 14px;
  border-radius: 20px;
}
.tr-inline {
  display: flex;
  justify-content: center;
  margin-top: 30px;
}

.tr-sec {
  max-width: 1200px;
  margin: 0 auto;
  padding: 120px clamp(16px, 3vw, 40px) 0;
}
.tr-sh h2 {
  margin: 12px 0 30px;
  font-size: clamp(34px, 4vw, 58px);
}
.tr-week {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 10px;
}
.tr-day {
  padding: 16px 14px;
  border-radius: 18px;
  border: 1px solid var(--ap-line);
  border-top: 4px solid var(--sc);
  background: var(--ap-card);
}
.tr-day b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 20px;
}
.tr-day p {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--ap-ink2);
}
.tr-steps {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}
.tr-step {
  padding: 24px;
  border-radius: 22px;
  border: 1px solid var(--ap-line);
  background: var(--ap-card);
}
.tr-step i {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--ap-accent);
  color: #fff;
  font-style: normal;
  font-weight: 700;
}
.tr-step b {
  display: block;
  margin-top: 16px;
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 24px;
}
.tr-step p {
  margin: 6px 0 0;
  font-size: 14px;
  line-height: 1.55;
  color: var(--ap-ink2);
}
.tr-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  padding: 160px 16px 140px;
  text-align: center;
}
.tr-end h2 {
  font-size: clamp(40px, 6vw, 84px);
}
.tr-end small {
  font-size: 13px;
  color: var(--ap-mute);
}
.tr-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 3vw, 40px);
  border-top: 1px solid var(--ap-line);
  font-size: 12px;
  color: var(--ap-mute);
}
.tr-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 959px) {
  .tr-body {
    grid-template-columns: minmax(0, 1fr);
  }
  .tr-ch {
    min-height: 0;
    max-width: none;
    padding: 60px 0;
    opacity: 1;
  }
  .tr-week {
    grid-template-columns: minmax(0, 1fr);
  }
  .tr-day {
    display: grid;
    grid-template-columns: 50px minmax(0, 1fr);
    align-items: baseline;
    border-top: 1px solid var(--ap-line);
    border-left: 4px solid var(--sc);
  }
  .tr-day p {
    margin: 0;
  }
  .tr-steps {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 560px) {
  .tr-bar nav a:not(.tr-btn) {
    display: none;
  }
}
</style>
