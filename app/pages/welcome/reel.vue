<script setup lang="ts">
/**
 * Landing design "Reel" (stories, mobile-first, generalist). The page isn't
 * scrolled, it's tapped: a story player in the middle, highlight circles on
 * top (Morning, Week, Coach, Session, Watch, Race, Friends, Season), each
 * story one feature with a live app screen in a 9:16 frame. Auto-advances,
 * tap right/left to skip, hold to pause, arrow keys work. Desktop shows the
 * neighbouring stories and the full list beside it.
 */
import { APP_DARK } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Reel · TriPlan in 13 stories',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Onest:wght@400;600;800;900&display=swap' },
  ],
})

type Slide = { g: string; h: string; p: string; c: string }
const GROUPS = [
  { key: 'morning', label: 'Morning', col: '#ff9a3c' },
  { key: 'week', label: 'Week', col: '#ff5e7a' },
  { key: 'coach', label: 'Coach', col: '#a98bff' },
  { key: 'session', label: 'Session', col: '#46c9a0' },
  { key: 'watch', label: 'Watch', col: '#ff5442' },
  { key: 'race', label: 'Race', col: '#4ea66e' },
  { key: 'friends', label: 'Friends', col: '#68a0c8' },
  { key: 'season', label: 'Season', col: '#f2c84b' },
] as const
const SLIDES: Slide[] = [
  { g: 'morning', h: 'Rough night? It noticed.', p: 'HRV against your own normal, sleep and Body Battery, before you’re out of bed.', c: 'ring' },
  { g: 'morning', h: 'Today swaps. You approve.', p: 'The threshold run becomes an easy swim and moves two days on.', c: 'today' },
  { g: 'week', h: 'Sunday 18:00: next week, drafted.', p: 'Last week reviewed, the next one written with a line on why.', c: 'sunday' },
  { g: 'week', h: 'Away midweek? Redrafted.', p: 'Quality before you fly, short hotel days, the long day kept.', c: 'week' },
  { g: 'coach', h: 'Ask for a swap.', p: 'Checked against the plan rules. Apply it, or undo it later.', c: 'proposal' },
  { g: 'coach', h: 'It remembers.', p: 'Injuries, tests, preferences. A notebook you can read and edit.', c: 'notes' },
  { g: 'session', h: 'Every rep vs its target.', p: 'Inside the band, outside it, or a touch quick.', c: 'planactual' },
  { g: 'session', h: '“How did it feel?”', p: 'Two lines from the coach, one from you. It reads both next time.', c: 'debrief' },
  { g: 'watch', h: 'On your wrist.', p: 'Steps and targets sent to Garmin. No phone, no guessing.', c: 'watch' },
  { g: 'race', h: 'Race day, planned.', p: 'Power by climb, every split, an hourly fuel plan. Drag the watts.', c: 'race' },
  { g: 'friends', h: 'Your squad’s week.', p: 'Everyone’s hours and sport mix, as a heartbeat.', c: 'pulse' },
  { g: 'friends', h: 'React. Never compare.', p: 'Nod, Fire, Quick, Grit, Flow. Your heart rate and map stay yours.', c: 'friends' },
  { g: 'season', h: 'Your year, wrapped.', p: 'Hours, records, your longest week. A story of your own to share.', c: 'wrapped' },
]
const DUR = 6500

const i = ref(0)
const paused = ref(false)
const elapsed = ref(0)
let raf = 0
let last = 0
function loop(now: number) {
  if (!last) last = now
  if (!paused.value) elapsed.value += now - last
  last = now
  if (elapsed.value >= DUR) go(1)
  raf = requestAnimationFrame(loop)
}
function go(d: number) {
  i.value = (i.value + d + SLIDES.length) % SLIDES.length
  elapsed.value = 0
}
function goGroup(key: string) {
  i.value = SLIDES.findIndex((s) => s.g === key)
  elapsed.value = 0
}
const slide = computed(() => SLIDES[i.value]!)
const group = computed(() => GROUPS.find((g) => g.key === slide.value.g)!)
const inGroup = computed(() => SLIDES.map((s, k) => ({ s, k })).filter((x) => x.s.g === slide.value.g))
const seen = ref(new Set<string>(['morning']))
watch(slide, (s) => seen.value.add(s.g))

/* tap left/right, hold to pause */
let downAt = 0
function down() {
  downAt = performance.now()
  paused.value = true
}
function up(e: PointerEvent) {
  paused.value = false
  if (performance.now() - downAt > 280) return
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  go(e.clientX - r.left < r.width * 0.3 ? -1 : 1)
}
function key(e: KeyboardEvent) {
  if (e.key === 'ArrowRight') go(1)
  if (e.key === 'ArrowLeft') go(-1)
  if (e.key === ' ' && (e.target as HTMLElement)?.tagName !== 'INPUT') {
    e.preventDefault()
    paused.value = !paused.value
  }
}
const watts = ref(185)
onMounted(() => {
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) raf = requestAnimationFrame(loop)
  else paused.value = true
  addEventListener('keydown', key)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  removeEventListener('keydown', key)
})
const prev = computed(() => SLIDES[(i.value - 1 + SLIDES.length) % SLIDES.length]!)
const next = computed(() => SLIDES[(i.value + 1) % SLIDES.length]!)
</script>

<template>
  <div class="rl5" :style="[APP_DARK, { '--g': group.col }]">
    <header class="r-bar">
      <NuxtLink to="/welcome" class="r-logo"><i />Reel</NuxtLink>
      <nav>
        <NuxtLink to="/welcome/features">Features</NuxtLink>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="r-btn r-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <div class="r-hl" role="tablist" aria-label="Stories">
      <button v-for="g in GROUPS" :key="g.key" role="tab" :aria-selected="slide.g === g.key" :class="{ on: slide.g === g.key, seen: seen.has(g.key) }" :style="{ '--c': g.col }" @click="goGroup(g.key)">
        <span class="hl-ring"><i>{{ g.label.slice(0, 1) }}</i></span>
        <small>{{ g.label }}</small>
      </button>
    </div>

    <main class="r-main">
      <aside class="r-side l">
        <h1>TriPlan in <em>13 stories.</em></h1>
        <p>An AI coach for running, cycling and triathlon. Tap through, or hold to pause. Everything you see is the app.</p>
        <NuxtLink to="/register" class="r-btn">Request access</NuxtLink>
        <small>Free in beta · Garmin or intervals.icu</small>
        <div class="r-ghost" aria-hidden="true"><b>Previous</b>{{ prev.h }}</div>
      </aside>

      <section class="r-player" :class="{ paused }" aria-roledescription="story" :aria-label="slide.h">
        <div class="r-ticks">
          <span v-for="x in inGroup" :key="x.k"><i :style="{ width: x.k < i ? '100%' : x.k === i ? `${(elapsed / DUR) * 100}%` : '0%' }" /></span>
        </div>
        <div class="r-top">
          <span class="av" :style="{ background: group.col }">{{ group.label.slice(0, 1) }}</span>
          <b>{{ group.label }}</b>
          <small>{{ i + 1 }} / {{ SLIDES.length }}</small>
          <button class="pp" :aria-label="paused ? 'Play' : 'Pause'" @click="paused = !paused">{{ paused ? '▶' : '❚❚' }}</button>
        </div>
        <div class="r-tap" @pointerdown="down" @pointerup="up" @pointerleave="paused = false" />
        <Transition name="r-sl" mode="out-in">
          <div :key="i" class="r-slide">
            <h2>{{ slide.h }}</h2>
            <div class="r-c" :class="`c-${slide.c}`" @pointerdown.stop @pointerup.stop>
              <LandingAppRing v-if="slide.c === 'ring'" strained :size="220" />
              <LandingAppToday v-else-if="slide.c === 'today'" strained stack />
              <LandingAppSunday v-else-if="slide.c === 'sunday'" />
              <LandingAppWeek v-else-if="slide.c === 'week'" event="travel" ghosts :rows-below="9999" :today="null" />
              <LandingAppProposal v-else-if="slide.c === 'proposal'" />
              <LandingAppNotebook v-else-if="slide.c === 'notes'" writing :count="1" />
              <LandingAppPlanActual v-else-if="slide.c === 'planactual'" />
              <LandingAppDebrief v-else-if="slide.c === 'debrief'" />
              <LandingAppWatch v-else-if="slide.c === 'watch'" :size="250" :speed="40" />
              <LandingAppRacePlan v-else-if="slide.c === 'race'" v-model:watts="watts" :fuel="false" />
              <LandingAppPulse v-else-if="slide.c === 'pulse'" />
              <LandingAppFriends v-else-if="slide.c === 'friends'" :count="2" :privacy="false" />
              <LandingAppWrapped v-else :width="210" :interval="2000" />
            </div>
            <p class="r-p">{{ slide.p }}</p>
          </div>
        </Transition>
        <div class="r-nav">
          <button aria-label="Previous story" @click="go(-1)">‹</button>
          <button aria-label="Next story" @click="go(1)">›</button>
        </div>
      </section>

      <aside class="r-side r">
        <div class="r-ghost" aria-hidden="true"><b>Next</b>{{ next.h }}</div>
        <ol class="r-list">
          <li v-for="(s, k) in SLIDES" :key="s.h" :class="{ on: k === i, done: k < i }">
            <button @click="(i = k), (elapsed = 0)"><i :style="{ background: GROUPS.find((g) => g.key === s.g)!.col }" />{{ s.h }}</button>
          </li>
        </ol>
      </aside>
    </main>

    <footer class="r-foot">
      <span>Reel · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.rl5 {
  --disp: 'Onest', 'Sora', sans-serif;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background:
    radial-gradient(60% 50% at 50% 40%, color-mix(in srgb, var(--g) 22%, transparent), transparent 70%),
    #0b0b0d;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
  transition: background 0.8s;
}
.r-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px clamp(16px, 3vw, 40px);
}
.r-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--disp);
  font-weight: 900;
  font-size: 22px;
}
.r-logo i {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: conic-gradient(#ff9a3c, #ff5e7a, #a98bff, #46c9a0, #f2c84b, #ff9a3c);
  -webkit-mask: radial-gradient(circle, transparent 6px, #000 7px);
  mask: radial-gradient(circle, transparent 6px, #000 7px);
}
.r-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.r-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: #0b0b0d;
  font-weight: 700;
  font-size: 15px;
}
.r-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.r-hl {
  display: flex;
  justify-content: center;
  gap: 14px;
  padding: 6px 16px 14px;
  overflow-x: auto;
  scrollbar-width: none;
}
.r-hl button {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.r-hl .hl-ring {
  display: grid;
  place-items: center;
  width: 58px;
  height: 58px;
  border-radius: 50%;
  padding: 3px;
  background: conic-gradient(var(--c), color-mix(in srgb, var(--c) 40%, #fff), var(--c));
  transition: transform 0.25s;
}
.r-hl button.seen:not(.on) .hl-ring {
  background: #34343a;
}
.r-hl button.on .hl-ring {
  transform: scale(1.1);
}
.r-hl .hl-ring i {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  border: 3px solid #0b0b0d;
  background: #18181c;
  font-style: normal;
  font-family: var(--disp);
  font-weight: 900;
  font-size: 18px;
  color: var(--c);
}
.r-hl small {
  font-size: 11px;
  color: var(--ap-ink2);
}
.r-main {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: clamp(20px, 4vw, 60px);
  padding: 4px clamp(16px, 3vw, 40px) 24px;
}
.r-side.l {
  justify-self: end;
  max-width: 340px;
}
.r-side.l h1 {
  margin: 0 0 14px;
  font-family: var(--disp);
  font-weight: 900;
  font-size: clamp(36px, 3.6vw, 56px);
  line-height: 0.95;
  letter-spacing: -0.03em;
}
.r-side.l h1 em {
  font-style: normal;
  color: var(--g);
  transition: color 0.6s;
}
.r-side.l p {
  margin: 0 0 22px;
  font-size: 15px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.r-side.l small {
  display: block;
  margin-top: 10px;
  font-size: 12px;
  color: var(--ap-mute);
}
.r-ghost {
  margin-top: 40px;
  padding: 14px 16px;
  border-radius: 16px;
  border: 1px solid #26262c;
  font-size: 13px;
  color: var(--ap-mute);
}
.r-side.r .r-ghost {
  margin: 0 0 18px;
}
.r-ghost b {
  display: block;
  margin-bottom: 4px;
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.r-player {
  position: relative;
  display: flex;
  flex-direction: column;
  width: min(420px, calc((100vh - 200px) * 9 / 16));
  min-width: 330px;
  aspect-ratio: 9 / 16;
  padding: 14px 16px 18px;
  border-radius: 28px;
  background:
    radial-gradient(120% 60% at 50% 0%, color-mix(in srgb, var(--g) 40%, transparent), transparent 70%),
    linear-gradient(180deg, #1b1b20, #121215);
  border: 1px solid #2a2a30;
  box-shadow:
    0 50px 120px -40px color-mix(in srgb, var(--g) 50%, transparent),
    0 30px 60px -20px rgba(0, 0, 0, 0.8);
  overflow: hidden;
  transition:
    background 0.6s,
    box-shadow 0.6s;
}
.r-ticks {
  display: flex;
  gap: 4px;
}
.r-ticks span {
  flex: 1;
  height: 3px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.2);
  overflow: hidden;
}
.r-ticks i {
  display: block;
  height: 100%;
  background: #fff;
}
.r-top {
  position: relative;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}
.r-top .av {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  color: #0b0b0d;
  font-family: var(--disp);
  font-weight: 900;
  font-size: 13px;
}
.r-top b {
  font-size: 13px;
}
.r-top small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  color: var(--ap-mute);
}
.r-top .pp {
  margin-left: auto;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  font-size: 10px;
  color: var(--ap-ink);
  background: rgba(255, 255, 255, 0.08);
}
.r-tap {
  position: absolute;
  inset: 60px 0 0;
  z-index: 1;
  cursor: pointer;
}
.r-slide {
  position: relative;
  z-index: 2;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  pointer-events: none;
}
.r-slide h2 {
  margin: 18px 0 14px;
  font-family: var(--disp);
  font-weight: 900;
  font-size: clamp(26px, 3vh, 34px);
  line-height: 1;
  letter-spacing: -0.03em;
}
.r-c {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  pointer-events: auto;
}
.r-c.c-ring,
.r-c.c-watch,
.r-c.c-wrapped {
  align-items: center;
}
.r-c :deep(.ap-today),
.r-c :deep(.ap-sun),
.r-c :deep(.ap-pa),
.r-c :deep(.ap-db),
.r-c :deep(.ap-rp),
.r-c :deep(.ap-pu),
.r-c :deep(.ap-fr) {
  padding: 14px;
  border-radius: 18px;
}
.r-c.c-week {
  overflow: hidden;
}
.r-c.c-week :deep(.ap-wk) {
  transform: scale(0.82);
  transform-origin: top center;
  margin-bottom: -18%;
}
.r-p {
  margin: 12px 0 0;
  font-size: 14px;
  line-height: 1.5;
  color: var(--ap-ink2);
}
.r-nav {
  position: absolute;
  inset: 50% 0 auto;
  z-index: 3;
  display: flex;
  justify-content: space-between;
  pointer-events: none;
}
.r-nav button {
  width: 34px;
  height: 34px;
  margin: 0 -2px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.4);
  font-size: 20px;
  line-height: 1;
  color: #fff;
  opacity: 0;
  pointer-events: auto;
  transition: opacity 0.2s;
}
.r-player:hover .r-nav button {
  opacity: 1;
}
.r-sl-enter-active,
.r-sl-leave-active {
  transition:
    opacity 0.25s,
    transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.r-sl-enter-from {
  opacity: 0;
  transform: translateX(30px) scale(0.98);
}
.r-sl-leave-to {
  opacity: 0;
  transform: translateX(-30px) scale(0.98);
}
.r-side.r {
  justify-self: start;
  max-width: 320px;
}
.r-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.r-list button {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 6px 8px;
  border-radius: 10px;
  text-align: left;
  font-size: 13px;
  color: var(--ap-mute);
  transition:
    background 0.2s,
    color 0.2s;
}
.r-list i {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  opacity: 0.5;
}
.r-list li.done button {
  color: var(--ap-ink2);
}
.r-list li.on button {
  background: rgba(255, 255, 255, 0.07);
  color: var(--ap-ink);
}
.r-list li.on i {
  opacity: 1;
}
.r-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 18px clamp(16px, 3vw, 40px);
  border-top: 1px solid #1d1d22;
  font-size: 12px;
  color: var(--ap-mute);
}
.r-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 1100px) {
  .r-main {
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
  }
  .r-side.l {
    order: 2;
    justify-self: center;
    max-width: 480px;
    text-align: center;
  }
  .r-side.r,
  .r-ghost {
    display: none;
  }
}
@media (max-width: 560px) {
  .r-bar nav a:not(.r-btn) {
    display: none;
  }
  .r-hl {
    justify-content: flex-start;
  }
  .r-main {
    padding: 0 8px 20px;
  }
  .r-player {
    width: 100%;
    min-width: 0;
    aspect-ratio: auto;
    min-height: calc(100svh - 190px);
  }
}
</style>
