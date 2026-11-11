<script setup lang="ts">
/**
 * Landing design "Mosaic" (dark, generalist). The whole app at once: a bento
 * wall where every tile is a live app component (readiness, watch, HRV, the
 * week, a coach proposal, the builder, friends, records, run form, the race,
 * Wrapped). A sport switch re-themes the wall for runners, cyclists or
 * triathletes. Below it, three deep dives: the week bending, one session read
 * back, and Sunday night.
 */
import { DEMO_EVENTS, DEMO_MODES, type DemoEvent, type DemoMode } from '~/utils/landing-demo'
import { APP_DARK, RECORDS } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Mosaic · Everything your training needs, in one place',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&display=swap' },
  ],
})

const mode = ref<DemoMode>('tri')
const strained = ref(false)
const event = ref<DemoEvent['key']>('planned')
const accepted = ref(false)
watch(event, () => (accepted.value = false))
const deepEvent = ref<DemoEvent['key']>('travel')
const trigger = computed(() => DEMO_EVENTS.find((e) => e.key === deepEvent.value)!.trigger)

/* the wall tilts toward the pointer, tile under it lights up */
const wall = ref<HTMLElement | null>(null)
function onMove(e: PointerEvent) {
  const el = wall.value
  if (!el || e.pointerType !== 'mouse') return
  const r = el.getBoundingClientRect()
  el.style.setProperty('--mx', `${e.clientX - r.left}px`)
  el.style.setProperty('--my', `${e.clientY - r.top}px`)
}

const recs = [RECORDS[0]!, RECORDS[1]!]
const SOURCES = [
  ['Garmin', 'Direct sync: activities, sleep, HRV, Body Battery.'],
  ['intervals.icu', 'Bring your history, zones and fitness as they are.'],
  ['Garmin export', 'Drop in your data zip and get years of history at once.'],
] as const

let cycle: ReturnType<typeof setInterval> | undefined
const touched = ref(false)
onMounted(() => {
  cycle = setInterval(() => {
    if (touched.value) return
    strained.value = !strained.value
  }, 6000)
})
onBeforeUnmount(() => clearInterval(cycle))
function pickMode(m: DemoMode) {
  touched.value = true
  mode.value = m
}
</script>

<template>
  <div class="mo" :style="APP_DARK">
    <header class="mo-bar">
      <NuxtLink to="/welcome" class="mo-logo"><span class="mo-mark"><i /><i /><i /><i /></span>Mosaic</NuxtLink>
      <nav>
        <a href="#week">The week</a>
        <a href="#session">Sessions</a>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="mo-btn mo-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section ref="wall" class="mo-wall" :class="mode" @pointermove="onMove">
      <div class="mo-t mo-head">
        <p class="mo-k">AI coaching · run · ride · tri</p>
        <h1>Your whole training life, <span>finally in one place.</span></h1>
        <p class="mo-lede">A plan that bends when life does, a coach that reads every session, and a morning check that tells you how hard to go. Every tile on this page is the app, running.</p>
        <div class="mo-modes" role="group" aria-label="Your sport">
          <button v-for="m in DEMO_MODES" :key="m.key" :class="{ on: mode === m.key }" @click="pickMode(m.key)">{{ m.label }}</button>
        </div>
        <div class="mo-cta">
          <NuxtLink to="/register" class="mo-btn">Request access</NuxtLink>
          <span>Free in beta · Garmin or intervals.icu</span>
        </div>
      </div>

      <div class="mo-t mo-ring">
        <small class="mo-lab">Readiness</small>
        <LandingAppRing :strained="strained" :size="150" />
        <button class="mo-flip" @click="(touched = true), (strained = !strained)">{{ strained ? 'Rough night' : 'Rested' }} ⇄</button>
      </div>
      <div class="mo-t mo-watch">
        <small class="mo-lab">On your wrist</small>
        <LandingAppWatch :mode="mode" :strained="strained" :size="250" :speed="50" />
      </div>
      <div class="mo-t mo-hrv">
        <LandingAppHrv :height="96" />
      </div>
      <div class="mo-t mo-week">
        <div class="mo-week-h">
          <small class="mo-lab">The week · it bends</small>
          <div class="mo-evs">
            <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
          </div>
        </div>
        <LandingAppWeek :mode="mode" :event="event" ghosts :rows-below="560" />
      </div>
      <div class="mo-t mo-wrap">
        <LandingAppWrapped :width="250" />
      </div>
      <div class="mo-t mo-today">
        <LandingAppToday :mode="mode" :strained="strained" :vitals="false" />
      </div>
      <div class="mo-t mo-prop">
        <small class="mo-lab">Coach</small>
        <LandingAppProposal autoplay />
      </div>
      <div class="mo-t mo-fr"><LandingAppFriends :count="2" :privacy="false" /></div>
      <div class="mo-t mo-build"><LandingAppBuilder /></div>
      <div class="mo-t mo-race"><LandingAppRace /></div>
      <div class="mo-t mo-form"><LandingAppForm /></div>
      <div v-for="(r, i) in recs" :key="r.label" class="mo-t" :class="`mo-rec${i + 1}`"><LandingAppRecord :rec="r" /></div>
    </section>

    <section id="week" class="mo-sec">
      <LandingReveal class="mo-sh">
        <p class="mo-k">01 · The week</p>
        <h2>Plans break. <span>Yours bends.</span></h2>
        <p>Say what’s coming, or let your watch say it. The coach redrafts the week with a good coach’s rules: hard days never back to back, quality kept, volume trimmed when life gets heavy. Every change is a card you accept or undo.</p>
      </LandingReveal>
      <div class="mo-evs mo-evs--lg">
        <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: deepEvent === e.key }" @click="deepEvent = e.key">{{ e.label }}</button>
      </div>
      <p class="mo-trig">{{ trigger }}</p>
      <div class="mo-deep">
        <LandingAppWeek :mode="mode" :event="deepEvent" :ghosts="!accepted" />
        <LandingAppChat :mode="mode" :event="deepEvent" :accepted="accepted" @accept="accepted = true" />
      </div>
    </section>

    <section id="session" class="mo-sec">
      <LandingReveal class="mo-sh">
        <p class="mo-k">02 · Every session</p>
        <h2>Read back to you, <span>rep by rep.</span></h2>
        <p>The coach finds the reps on its own, checks them against the plan and writes you two lines. You tell it how it felt; it remembers.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="mo-an">
        <LandingAppTelemetry class="mo-an-tel" />
        <LandingAppZones :show="shown" />
        <LandingAppDebrief />
      </LandingReveal>
    </section>

    <section class="mo-sec">
      <LandingReveal class="mo-sh">
        <p class="mo-k">03 · Sunday night</p>
        <h2>Next week, drafted <span>before you ask.</span></h2>
        <p>Every Sunday evening the coach reviews the week you had, reads its notes on you and drafts the next one, with a line on why. Nothing changes until you accept.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="mo-sun">
        <LandingAppSunday :play="shown" />
        <LandingAppNotebook :writing="shown" :count="2" />
      </LandingReveal>
    </section>

    <section class="mo-sec">
      <div class="mo-src">
        <LandingReveal v-for="(s, i) in SOURCES" :key="s[0]" class="mo-src-c" :style="{ transitionDelay: `${i * 0.08}s` }">
          <b>{{ s[0] }}</b>
          <p>{{ s[1] }}</p>
        </LandingReveal>
      </div>
    </section>

    <section class="mo-end">
      <div class="mo-end-tiles" aria-hidden="true"><i v-for="n in 24" :key="n" :style="{ animationDelay: `${(n % 7) * 0.3}s` }" /></div>
      <h2>All of it. <span>One app.</span></h2>
      <NuxtLink to="/register" class="mo-btn">Request access</NuxtLink>
      <NuxtLink to="/welcome/features" class="mo-more">See every feature →</NuxtLink>
    </section>

    <footer class="mo-foot">
      <span>Mosaic · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.mo {
  --disp: 'Bricolage Grotesque', 'Sora', sans-serif;
  --hi: #ff6a4d;
  min-height: 100vh;
  background: #0c0b0a;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.mo-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px clamp(16px, 3vw, 40px);
}
.mo-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--disp);
  font-weight: 800;
  font-size: 22px;
  letter-spacing: -0.03em;
}
.mo-mark {
  display: grid;
  grid-template-columns: 9px 9px;
  gap: 2px;
}
.mo-mark i {
  width: 9px;
  height: 9px;
  border-radius: 2px;
  background: var(--ap-swim);
}
.mo-mark i:nth-child(2) {
  background: var(--ap-bike);
}
.mo-mark i:nth-child(3) {
  background: var(--ap-run);
}
.mo-mark i:nth-child(4) {
  background: var(--ap-warn);
}
.mo-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.mo-btn {
  display: inline-flex;
  padding: 13px 22px;
  border-radius: 14px;
  background: var(--hi);
  color: #160805;
  font-weight: 700;
  font-size: 15px;
  transition:
    transform 0.2s,
    box-shadow 0.2s;
}
.mo-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 40px -10px var(--hi);
}
.mo-btn--sm {
  padding: 8px 14px;
  border-radius: 10px;
  font-size: 13px;
}
.mo-k,
.mo-lab {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-mute);
}

/* ── the wall ── */
.mo-wall {
  --mx: -999px;
  --my: -999px;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-template-areas:
    'head head ring watch'
    'head head hrv  watch'
    'week week week wrap'
    'today today prop wrap'
    'fr build build race'
    'form form rec1 rec2';
  gap: 14px;
  max-width: 1360px;
  margin: 0 auto;
  padding: 10px clamp(16px, 3vw, 40px) 0;
}
.mo-t {
  position: relative;
  min-width: 0;
  padding: 18px;
  border-radius: 26px;
  background:
    radial-gradient(420px circle at var(--mx) var(--my), rgba(255, 255, 255, 0.07), transparent 60%) fixed,
    #151412;
  border: 1px solid #262420;
  overflow: hidden;
  animation: mo-in 0.8s cubic-bezier(0.2, 0.8, 0.2, 1) both;
  transition:
    transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1),
    border-color 0.35s;
}
.mo-t:hover {
  transform: translateY(-3px);
  border-color: #3b3832;
}
.mo-t:nth-child(2) { animation-delay: 0.05s; }
.mo-t:nth-child(3) { animation-delay: 0.1s; }
.mo-t:nth-child(4) { animation-delay: 0.15s; }
.mo-t:nth-child(5) { animation-delay: 0.2s; }
.mo-t:nth-child(6) { animation-delay: 0.25s; }
.mo-t:nth-child(7) { animation-delay: 0.3s; }
.mo-t:nth-child(8) { animation-delay: 0.35s; }
.mo-t:nth-child(n + 9) { animation-delay: 0.4s; }
@keyframes mo-in {
  from {
    opacity: 0;
    transform: translateY(26px) scale(0.98);
  }
}
/* components that bring their own card sit flush inside a tile */
.mo-t :deep(.ap-hrv),
.mo-t :deep(.ap-today),
.mo-t :deep(.ap-fr),
.mo-t :deep(.ap-race),
.mo-t :deep(.ap-fm),
.mo-t :deep(.ap-rc),
.mo-t :deep(.ap-pr .card) {
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
}
.mo-t :deep(.ap-bd) {
  border: 0;
  border-radius: 16px;
  margin: -18px;
  height: calc(100% + 36px);
}
.mo-lab {
  display: block;
  margin-bottom: 12px;
}
.mo-head {
  grid-area: head;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: clamp(24px, 3vw, 44px);
  background:
    radial-gradient(80% 90% at 100% 0%, color-mix(in srgb, var(--hi) 22%, transparent), transparent 60%),
    radial-gradient(60% 70% at 0% 100%, color-mix(in srgb, var(--ap-swim) 18%, transparent), transparent 60%),
    #151412;
}
.mo-wall.run .mo-head {
  --hi: #ff6a4d;
}
.mo-wall.ride .mo-head {
  --hi: #4ea66e;
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 800;
  letter-spacing: -0.04em;
  line-height: 0.95;
}
h1 {
  margin: 16px 0 18px;
  font-size: clamp(42px, 5.4vw, 80px);
}
h1 span,
h2 span {
  color: var(--hi);
}
.mo-wall.ride h1 span {
  color: var(--ap-bike);
}
.mo-wall.run h1 span {
  color: var(--ap-run);
}
.mo-lede {
  max-width: 540px;
  font-size: 16px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.mo-modes {
  display: inline-flex;
  align-self: flex-start;
  gap: 4px;
  margin: 22px 0 24px;
  padding: 4px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid #2a2824;
}
.mo-modes button {
  padding: 8px 16px;
  border-radius: 10px;
  font-size: 14px;
  color: var(--ap-mute);
  transition:
    background 0.3s,
    color 0.3s;
}
.mo-modes button.on {
  background: var(--ap-ink);
  color: #0c0b0a;
  font-weight: 600;
}
.mo-cta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  font-size: 13px;
  color: var(--ap-mute);
}
.mo-ring {
  grid-area: ring;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.mo-ring .mo-lab {
  align-self: flex-start;
}
.mo-flip {
  margin-top: 8px;
  padding: 4px 12px;
  border-radius: 99px;
  border: 1px solid #2f2d28;
  font-size: 12px;
  color: var(--ap-ink2);
}
.mo-watch {
  grid-area: watch;
  display: flex;
  flex-direction: column;
  align-items: center;
  background:
    radial-gradient(70% 50% at 50% 60%, color-mix(in srgb, var(--ap-run) 14%, transparent), transparent 70%),
    #151412;
}
.mo-watch .mo-lab {
  align-self: flex-start;
}
.mo-watch :deep(.ap-w) {
  margin: auto 0;
}
.mo-hrv {
  grid-area: hrv;
}
.mo-hrv :deep(.ap-hrv .legend),
.mo-hrv :deep(.ap-hrv .foot) {
  display: none;
}
.mo-week {
  grid-area: week;
}
.mo-week-h {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}
.mo-week-h .mo-lab {
  margin: 0;
}
.mo-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.mo-evs button {
  padding: 6px 12px;
  border-radius: 10px;
  border: 1px solid #2f2d28;
  font-size: 12px;
  color: var(--ap-ink2);
  transition: all 0.25s;
}
.mo-evs button.on {
  border-color: var(--hi);
  background: color-mix(in srgb, var(--hi) 14%, transparent);
  color: var(--ap-ink);
}
.mo-wrap {
  grid-area: wrap;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
  background:
    radial-gradient(60% 40% at 50% 100%, color-mix(in srgb, var(--ap-accent) 18%, transparent), transparent),
    #151412;
}
.mo-today {
  grid-area: today;
}
.mo-prop {
  grid-area: prop;
}
.mo-prop :deep(.ap-pr .me) {
  font-size: 12px;
}
.mo-fr {
  grid-area: fr;
}
.mo-build {
  grid-area: build;
}
.mo-race {
  grid-area: race;
}
.mo-form {
  grid-area: form;
}
.mo-rec1 {
  grid-area: rec1;
}
.mo-rec2 {
  grid-area: rec2;
}

/* ── deep dives ── */
.mo-sec {
  max-width: 1240px;
  margin: 0 auto;
  padding: 130px clamp(16px, 3vw, 40px) 0;
}
.mo-sh {
  max-width: 680px;
}
h2 {
  margin: 12px 0 16px;
  font-size: clamp(38px, 4.6vw, 66px);
}
.mo-sh p:last-child {
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.mo-evs--lg {
  margin-top: 28px;
}
.mo-evs--lg button {
  padding: 10px 16px;
  font-size: 14px;
}
.mo-trig {
  margin: 14px 0 20px;
  font-size: 15px;
  color: var(--ap-mute);
}
.mo-deep {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 330px;
  gap: 18px;
  align-items: start;
}
.mo-an {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 18px;
  margin-top: 36px;
}
.mo-an-tel {
  grid-row: span 2;
}
.mo-sun {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 18px;
  margin-top: 36px;
  align-items: start;
}
.mo-src {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}
.mo-src-c {
  padding: 24px;
  border-radius: 22px;
  border: 1px solid #262420;
  background: #151412;
}
.mo-src-c b {
  font-family: var(--disp);
  font-size: 24px;
  letter-spacing: -0.02em;
}
.mo-src-c p {
  margin: 8px 0 0;
  font-size: 14px;
  line-height: 1.55;
  color: var(--ap-ink2);
}
.mo-end {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  padding: 170px 16px 150px;
  text-align: center;
  overflow: hidden;
}
.mo-end-tiles {
  position: absolute;
  inset: 40px 0;
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 10px;
  max-width: 1100px;
  margin: 0 auto;
  opacity: 0.4;
  mask-image: radial-gradient(closest-side, transparent 40%, #000);
}
.mo-end-tiles i {
  border-radius: 14px;
  background: #1a1916;
  animation: mo-glint 4s ease-in-out infinite;
}
.mo-end-tiles i:nth-child(3n) {
  background: color-mix(in srgb, var(--ap-swim) 30%, #1a1916);
}
.mo-end-tiles i:nth-child(5n) {
  background: color-mix(in srgb, var(--ap-bike) 30%, #1a1916);
}
.mo-end-tiles i:nth-child(7n) {
  background: color-mix(in srgb, var(--ap-run) 30%, #1a1916);
}
@keyframes mo-glint {
  50% {
    opacity: 0.4;
  }
}
.mo-end h2,
.mo-end a {
  position: relative;
}
.mo-more {
  font-size: 14px;
  color: var(--ap-ink2);
  text-decoration: underline;
  text-underline-offset: 4px;
}
.mo-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 3vw, 40px);
  border-top: 1px solid #262420;
  font-size: 12px;
  color: var(--ap-mute);
}
.mo-foot nav {
  display: flex;
  gap: 18px;
}

@media (max-width: 1100px) {
  .mo-wall {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-areas:
      'head head'
      'ring watch'
      'hrv watch'
      'week week'
      'today today'
      'prop wrap'
      'fr race'
      'build build'
      'form form'
      'rec1 rec2';
  }
  .mo-deep,
  .mo-an,
  .mo-sun {
    grid-template-columns: minmax(0, 1fr);
  }
  .mo-an-tel {
    grid-row: auto;
  }
}
@media (max-width: 640px) {
  .mo-bar nav a:not(.mo-btn) {
    display: none;
  }
  .mo-wall {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'head' 'ring' 'watch' 'hrv' 'today' 'week' 'prop' 'build' 'fr' 'wrap' 'race' 'form' 'rec1' 'rec2';
  }
  .mo-src {
    grid-template-columns: minmax(0, 1fr);
  }
  .mo-sec {
    padding-top: 96px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .mo-t {
    animation: none;
  }
}
</style>
