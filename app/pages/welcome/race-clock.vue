<script setup lang="ts">
/**
 * Landing concept A, "Race Clock": a night-broadcast race feed. A live race
 * clock ticks from the moment the page opens; scrolling races you through swim
 * → T1 → bike → T2 → run on one pinned stage, each sport its own moving world.
 * Always dark by design (its own palette below, sport colours from the tokens).
 */
definePageMeta({ layout: false })
useHead({
  title: 'TriPlan · A coach that reads every second',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    {
      rel: 'stylesheet',
      href: 'https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@500;700;900&display=swap',
    },
  ],
})

const clock = ref('00:00:00')
const tenths = ref('0')
const stage = ref(0)
const progress = ref(0)
const flash = ref<string | null>(null)
const story = ref<HTMLElement | null>(null)

const legs = [
  {
    key: 'swim',
    label: 'Swim',
    dist: '3.8 km',
    kicker: '01 · It reads the set',
    title: 'Not your average pace. Every 100.',
    body: 'Your coach reads the swim the way a coach on deck would: 100 m splits against your CSS, how the stroke count held up, which reps you swam easy on purpose. Auto-laps are ignored; real reps are not.',
    stat: [
      ['100 m', '1:53'],
      ['CSS', '1:52'],
      ['Strokes', '24 / 50'],
    ],
  },
  {
    key: 'bike',
    label: 'Bike',
    dist: '180 km',
    kicker: '02 · It plans the week',
    title: 'Next week, written around your life.',
    body: 'Travelling Tuesday? Sick Monday? Tell it once. Every Sunday it drafts your next week from your outline, your fatigue and your notes, and checks it against hard-day rules before you ever see it.',
    stat: [
      ['NP', '193 W'],
      ['IF', '0.81'],
      ['Load', '167'],
    ],
  },
  {
    key: 'run',
    label: 'Run',
    dist: '42.2 km',
    kicker: '03 · It lands on your wrist',
    title: 'Accept it. It is on your Garmin.',
    body: 'Every session is a real structured workout: paces, power, HR caps. Accept the draft and it lands on your watch, ready for the morning. Afterwards it asks how it felt, and remembers.',
    stat: [
      ['Rep 1', '4:36'],
      ['Rep 2', '4:35'],
      ['Rep 3', '4:34'],
    ],
  },
] as const

const leg = computed(() => legs[stage.value]!)

const ticker = [
  'HRV 7-day vs 60-day baseline',
  'Fitness · Fatigue · Form',
  '100 m swim splits',
  'Decoupling, honestly flagged',
  'Rolling weekly plans',
  'Garmin + intervals.icu',
  'A notebook your coach keeps',
  'Hard days never stacked',
  'Race-day predictions',
]

function fmt(s: number) {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = Math.floor(s % 60)
  return [h, m, sec].map((n) => String(n).padStart(2, '0')).join(':')
}

let raf = 0
let flashTimer: ReturnType<typeof setTimeout> | undefined

function onScroll() {
  const el = story.value
  if (!el) return
  const r = el.getBoundingClientRect()
  const total = r.height - window.innerHeight
  const p = Math.min(1, Math.max(0, -r.top / Math.max(1, total)))
  progress.value = p
  stage.value = p < 1 / 3 ? 0 : p < 2 / 3 ? 1 : 2
}

watch(stage, (next, prev) => {
  if (next === prev) return
  flash.value = next > prev ? (next === 1 ? 'T1' : 'T2') : prev === 1 ? 'T1' : 'T2'
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => (flash.value = null), 900)
})

onMounted(() => {
  const t0 = performance.now()
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const tick = () => {
    const s = (performance.now() - t0) / 1000
    clock.value = fmt(s)
    tenths.value = String(Math.floor((s * 10) % 10))
    raf = requestAnimationFrame(tick)
  }
  if (!reduce) tick()
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  clearTimeout(flashTimer)
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onScroll)
})

const teeth = Array.from({ length: 40 }, (_, i) => i * 9)
</script>

<template>
  <div class="rc">
    <!-- ───────────── top bar ───────────── -->
    <header class="rc-bar">
      <NuxtLink to="/welcome" class="rc-brand">
        <span class="rc-mark">TP</span>
        <span>TriPlan</span>
      </NuxtLink>
      <nav class="rc-nav">
        <span class="rc-live"><i />Invite-only beta</span>
        <NuxtLink to="/login" class="rc-link">Sign in</NuxtLink>
      </nav>
    </header>

    <!-- ───────────── hero: the race clock ───────────── -->
    <section class="rc-hero">
      <div class="rc-lanes" aria-hidden="true" />
      <p class="rc-kicker"><i />Race clock · your session started when you opened this page</p>
      <h1 class="rc-clock" aria-label="Race clock">
        <span>{{ clock }}</span><small>.{{ tenths }}</small>
      </h1>
      <p class="rc-head">
        A coach that reads<br />
        <em>every second</em> you train.
      </p>
      <p class="rc-sub">
        TriPlan connects to your Garmin, reads every swim set, ride and run, remembers what matters, and writes your next week around
        your real life. One coach for all three sports.
      </p>
      <div class="rc-cta">
        <NuxtLink to="/register" class="rc-btn">Request an invite</NuxtLink>
        <a href="#course" class="rc-btn rc-btn--ghost">Watch the course ↓</a>
      </div>

      <!-- course strip with a moving athlete -->
      <div class="rc-course" aria-hidden="true">
        <div class="rc-seg rc-seg--swim"><b>Swim</b><span>3.8</span></div>
        <div class="rc-seg rc-seg--t">T1</div>
        <div class="rc-seg rc-seg--bike"><b>Bike</b><span>180</span></div>
        <div class="rc-seg rc-seg--t">T2</div>
        <div class="rc-seg rc-seg--run"><b>Run</b><span>42.2</span></div>
        <div class="rc-athlete" />
      </div>
    </section>

    <!-- ───────────── story: pinned stage, three worlds ───────────── -->
    <section id="course" ref="story" class="rc-story">
      <div class="rc-sticky">
        <div class="rc-stage" :data-leg="leg.key">
          <!-- swim world -->
          <div class="rc-world rc-world--swim" :class="{ on: stage === 0 }" aria-hidden="true">
            <svg viewBox="0 0 1200 600" preserveAspectRatio="none">
              <g v-for="i in 6" :key="i" class="rc-wave" :style="{ animationDuration: 6 + i * 1.7 + 's', opacity: 0.18 + i * 0.1 }">
                <path
                  :d="`M0 ${150 + i * 60} q75 -${18 + i * 3} 150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 t150 0 V600 H0 Z`"
                />
              </g>
            </svg>
            <div class="rc-rope" />
            <div class="rc-rope rc-rope--b" />
          </div>
          <!-- bike world -->
          <div class="rc-world rc-world--bike" :class="{ on: stage === 1 }" aria-hidden="true">
            <div class="rc-road" />
            <svg class="rc-ring" viewBox="-110 -110 220 220">
              <circle r="78" class="rc-ring-body" />
              <circle r="30" class="rc-ring-hub" />
              <rect v-for="a in teeth" :key="a" x="-4" y="-96" width="8" height="16" rx="2" :transform="`rotate(${a})`" />
              <g v-for="a in [0, 72, 144, 216, 288]" :key="'s' + a" :transform="`rotate(${a})`">
                <rect x="-6" y="-74" width="12" height="46" rx="6" class="rc-ring-spoke" />
              </g>
            </svg>
          </div>
          <!-- run world -->
          <div class="rc-world rc-world--run" :class="{ on: stage === 2 }" aria-hidden="true">
            <svg viewBox="0 0 800 460" preserveAspectRatio="xMidYMid meet">
              <path
                v-for="i in 6"
                :key="i"
                :d="`M${220 - i * 22} ${80 - i * 10} H${580 + i * 22} A${150 + i * 22} ${150 + i * 22} 0 0 1 ${580 + i * 22} ${380 + i * 10} H${220 - i * 22} A${150 + i * 22} ${150 + i * 22} 0 0 1 ${220 - i * 22} ${80 - i * 10} Z`"
                class="rc-lane"
              />
              <circle r="9" class="rc-runner">
                <animateMotion dur="7s" repeatCount="indefinite" path="M176 60 H624 A194 194 0 0 1 624 400 H176 A194 194 0 0 1 176 60 Z" />
              </circle>
              <circle r="9" class="rc-runner rc-runner--ghost">
                <animateMotion dur="7.6s" repeatCount="indefinite" path="M176 60 H624 A194 194 0 0 1 624 400 H176 A194 194 0 0 1 176 60 Z" />
              </circle>
            </svg>
          </div>

          <div class="rc-hud">
            <div class="rc-hud-leg">
              <span>{{ leg.label }}</span><small>{{ leg.dist }}</small>
            </div>
            <div class="rc-hud-stats">
              <div v-for="[k, v] in leg.stat" :key="leg.key + k">
                <small>{{ k }}</small><b>{{ v }}</b>
              </div>
            </div>
            <div class="rc-progress"><i :style="{ transform: `scaleX(${progress})` }" /></div>
          </div>

          <Transition name="rc-flash">
            <div v-if="flash" class="rc-flash">{{ flash }}</div>
          </Transition>
        </div>
      </div>

      <div class="rc-cards">
        <article v-for="(l, i) in legs" :key="l.key" class="rc-card" :class="{ on: stage === i }" :data-leg="l.key">
          <p class="rc-card-k">{{ l.kicker }}</p>
          <h2>{{ l.title }}</h2>
          <p>{{ l.body }}</p>
        </article>
      </div>
    </section>

    <!-- ───────────── finish ───────────── -->
    <section class="rc-finish">
      <div class="rc-checker" aria-hidden="true" />
      <div class="rc-ticker" aria-hidden="true">
        <div class="rc-ticker-track">
          <span v-for="(t, i) in [...ticker, ...ticker]" :key="i">{{ t }}<i>◆</i></span>
        </div>
      </div>
      <div class="rc-finish-body">
        <p class="rc-kicker"><i />Finish line</p>
        <h2>Your start wave<br />is open.</h2>
        <p class="rc-sub">TriPlan is in a small invite-only beta for triathletes training with Garmin. Bring your history; your coach reads it on day one.</p>
        <div class="rc-cta">
          <NuxtLink to="/register" class="rc-btn">Request an invite</NuxtLink>
          <NuxtLink to="/login" class="rc-btn rc-btn--ghost">I have an account</NuxtLink>
        </div>
      </div>
    </section>

    <footer class="rc-foot">
      <span>© {{ new Date().getFullYear() }} TriPlan</span>
      <nav>
        <NuxtLink to="/privacy">Privacy</NuxtLink>
        <NuxtLink to="/terms">Terms</NuxtLink>
        <NuxtLink to="/legal">Company</NuxtLink>
      </nav>
    </footer>
  </div>
</template>

<style scoped>
.rc {
  /* Fixed palette: this page looks the same in light and dark mode. */
  --rc-accent: 206 40 27;
  --rc-sport-run: 206 40 27;

  --rc-bg: 7 9 8;
  --rc-ink: 240 238 230;
  --rc-dim: 150 152 146;
  --rc-line: 40 44 42;
  --rc-red: var(--rc-accent);
  --rc-swim: 72 150 205;
  --rc-bike: 64 170 105;
  --rc-run: var(--rc-sport-run);
  background: rgb(var(--rc-bg));
  color: rgb(var(--rc-ink));
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  overflow-x: clip;
  min-height: 100dvh;
}
.rc :where(h1, h2) {
  font-family: 'Big Shoulders Display', 'Anybody', sans-serif;
}

/* bar */
.rc-bar {
  position: fixed;
  inset: 0 0 auto;
  z-index: 30;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 18px clamp(16px, 4vw, 48px);
  background: linear-gradient(rgb(var(--rc-bg) / 0.9), rgb(var(--rc-bg) / 0));
}
.rc-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.rc-mark {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: rgb(var(--rc-red));
  color: white;
  font-size: 12px;
}
.rc-nav {
  display: flex;
  gap: 20px;
  align-items: center;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.12em;
}
.rc-live {
  display: none;
  align-items: center;
  gap: 8px;
  color: rgb(var(--rc-dim));
}
.rc-live i,
.rc-kicker i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: rgb(var(--rc-red));
  animation: rc-blink 1.2s steps(2) infinite;
}
@media (min-width: 720px) {
  .rc-live {
    display: inline-flex;
  }
}
.rc-link {
  border-bottom: 1px solid rgb(var(--rc-ink) / 0.4);
  padding-bottom: 2px;
}

/* hero */
.rc-hero {
  position: relative;
  min-height: 100dvh;
  padding: 120px clamp(16px, 4vw, 48px) 170px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.rc-lanes {
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(180deg, transparent 0 79px, rgb(var(--rc-line)) 79px 80px);
  mask-image: radial-gradient(ellipse at 60% 40%, black, transparent 75%);
  animation: rc-lanes 9s linear infinite;
  pointer-events: none;
}
.rc-kicker {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: rgb(var(--rc-dim));
  animation: rc-rise 0.8s 0.1s both;
}
.rc-clock {
  position: relative;
  font-weight: 900;
  font-size: clamp(4.2rem, 19vw, 17rem);
  line-height: 0.85;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
  margin: 18px 0 8px;
  animation: rc-rise 0.9s 0.2s both;
}
.rc-clock small {
  font-size: 0.32em;
  color: rgb(var(--rc-red));
  margin-left: 0.08em;
}
.rc-head {
  position: relative;
  font-family: 'Big Shoulders Display', sans-serif;
  font-weight: 700;
  font-size: clamp(2rem, 5.4vw, 4.4rem);
  line-height: 0.95;
  text-transform: uppercase;
  animation: rc-rise 0.9s 0.35s both;
}
.rc-head em {
  font-style: normal;
  color: rgb(var(--rc-red));
}
.rc-sub {
  position: relative;
  max-width: 560px;
  margin-top: 20px;
  font-size: 14px;
  line-height: 1.7;
  color: rgb(var(--rc-dim));
  animation: rc-rise 0.9s 0.5s both;
}
.rc-cta {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 28px;
  animation: rc-rise 0.9s 0.65s both;
}
.rc-btn {
  padding: 15px 22px;
  border-radius: 999px;
  background: rgb(var(--rc-red));
  color: white;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  transition: transform 0.2s, box-shadow 0.2s;
}
.rc-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 10px 30px -8px rgb(var(--rc-red) / 0.7);
}
.rc-btn--ghost {
  background: transparent;
  color: rgb(var(--rc-ink));
  box-shadow: inset 0 0 0 1px rgb(var(--rc-ink) / 0.35);
}
.rc-btn--ghost:hover {
  box-shadow: inset 0 0 0 1px rgb(var(--rc-ink));
}

.rc-course {
  position: absolute;
  left: clamp(16px, 4vw, 48px);
  right: clamp(16px, 4vw, 48px);
  bottom: 48px;
  display: grid;
  grid-template-columns: 3fr 0.6fr 8fr 0.6fr 5fr;
  gap: 4px;
  height: 46px;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.14em;
}
.rc-seg {
  position: relative;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  padding: 0 8px 7px;
  border-top: 3px solid currentColor;
  color: rgb(var(--rc-dim));
  overflow: hidden;
}
.rc-seg b {
  font-weight: 600;
  color: rgb(var(--rc-ink));
}
.rc-seg--swim {
  color: rgb(var(--rc-swim));
}
.rc-seg--bike {
  color: rgb(var(--rc-bike));
}
.rc-seg--run {
  color: rgb(var(--rc-run));
}
.rc-seg--t {
  justify-content: center;
  border-top-style: dashed;
}
.rc-seg span {
  display: none;
}
@media (min-width: 640px) {
  .rc-seg span {
    display: inline;
  }
}
.rc-athlete {
  position: absolute;
  top: -8px;
  left: 0;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: rgb(var(--rc-ink));
  box-shadow: 0 0 0 5px rgb(var(--rc-ink) / 0.15), 0 0 24px 4px rgb(var(--rc-ink) / 0.5);
  animation: rc-athlete 14s cubic-bezier(0.45, 0, 0.55, 1) infinite;
}

/* story */
.rc-story {
  position: relative;
  height: 330vh;
}
.rc-sticky {
  position: sticky;
  top: 0;
  height: 100dvh;
  padding: 76px clamp(16px, 4vw, 48px) 24px;
}
.rc-stage {
  position: relative;
  height: 100%;
  border-radius: 28px;
  overflow: hidden;
  background: rgb(14 17 16);
  box-shadow: inset 0 0 0 1px rgb(var(--rc-line));
  transition: background 0.8s;
}
.rc-stage[data-leg='swim'] {
  background: radial-gradient(ellipse at 30% 20%, rgb(var(--rc-swim) / 0.28), rgb(10 18 26) 70%);
}
.rc-stage[data-leg='bike'] {
  background: radial-gradient(ellipse at 70% 30%, rgb(var(--rc-bike) / 0.22), rgb(9 16 12) 70%);
}
.rc-stage[data-leg='run'] {
  background: radial-gradient(ellipse at 50% 60%, rgb(var(--rc-run) / 0.25), rgb(20 9 8) 70%);
}
.rc-world {
  position: absolute;
  inset: 0;
  opacity: 0;
  transform: scale(1.06);
  transition: opacity 0.7s, transform 1.1s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.rc-world.on {
  opacity: 1;
  transform: none;
}
.rc-world svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.rc-wave path {
  fill: rgb(var(--rc-swim));
}
.rc-wave {
  animation: rc-wave linear infinite;
}
.rc-rope {
  position: absolute;
  left: 0;
  right: 0;
  top: 34%;
  height: 6px;
  background: repeating-linear-gradient(90deg, rgb(var(--rc-ink) / 0.7) 0 14px, rgb(var(--rc-red)) 14px 28px);
  border-radius: 3px;
  opacity: 0.55;
  animation: rc-rope 3s linear infinite;
}
.rc-rope--b {
  top: 62%;
  animation-duration: 4.4s;
  opacity: 0.35;
}
.rc-road {
  position: absolute;
  left: -50%;
  right: -50%;
  bottom: -30%;
  height: 90%;
  transform: perspective(500px) rotateX(68deg);
  background:
    linear-gradient(90deg, transparent 47.6%, rgb(var(--rc-ink) / 0.9) 47.6% 48.4%, transparent 48.4% 51.6%, rgb(var(--rc-ink) / 0.9) 51.6% 52.4%, transparent 52.4%),
    repeating-linear-gradient(0deg, transparent 0 60px, rgb(var(--rc-bike) / 0.9) 60px 110px);
  background-size:
    100% 100%,
    3% 170px;
  background-repeat: no-repeat, repeat-y;
  background-position:
    0 0,
    50% 0;
  animation: rc-road 0.6s linear infinite;
  mask-image: linear-gradient(transparent, black 40%);
}
.rc-ring {
  position: absolute !important;
  width: min(46vw, 340px) !important;
  height: min(46vw, 340px) !important;
  inset: 14% auto auto 50% !important;
  translate: -50% 0;
  fill: rgb(var(--rc-bike));
  animation: rc-spin 0.65s linear infinite;
  filter: drop-shadow(0 0 30px rgb(var(--rc-bike) / 0.5));
}
.rc-ring-body {
  fill: none;
  stroke: rgb(var(--rc-bike));
  stroke-width: 10;
}
.rc-ring-hub {
  fill: rgb(var(--rc-ink));
}
.rc-ring-spoke {
  fill: rgb(var(--rc-bike) / 0.7);
}
.rc-lane {
  fill: none;
  stroke: rgb(var(--rc-run) / 0.55);
  stroke-width: 1.4;
}
.rc-lane:nth-child(odd) {
  stroke: rgb(var(--rc-ink) / 0.18);
}
.rc-runner {
  fill: rgb(var(--rc-ink));
  filter: drop-shadow(0 0 10px rgb(var(--rc-ink)));
}
.rc-runner--ghost {
  fill: rgb(var(--rc-run));
  opacity: 0.8;
  filter: drop-shadow(0 0 10px rgb(var(--rc-run)));
}

.rc-hud {
  position: absolute;
  left: 20px;
  right: 20px;
  bottom: 20px;
  display: grid;
  gap: 14px;
}
.rc-hud-leg {
  display: flex;
  align-items: baseline;
  gap: 12px;
  font-family: 'Big Shoulders Display', sans-serif;
  text-transform: uppercase;
}
.rc-hud-leg span {
  font-size: clamp(3rem, 11vw, 8rem);
  font-weight: 900;
  line-height: 0.8;
}
.rc-hud-leg small {
  font-size: clamp(1rem, 2.4vw, 1.8rem);
  font-weight: 500;
  color: rgb(var(--rc-dim));
}
.rc-hud-stats {
  display: flex;
  gap: clamp(16px, 4vw, 40px);
}
.rc-hud-stats div {
  display: grid;
  gap: 2px;
  animation: rc-rise 0.5s both;
}
.rc-hud-stats div:nth-child(2) {
  animation-delay: 0.08s;
}
.rc-hud-stats div:nth-child(3) {
  animation-delay: 0.16s;
}
.rc-hud-stats small {
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: rgb(var(--rc-dim));
}
.rc-hud-stats b {
  font-size: clamp(1.1rem, 2.6vw, 1.6rem);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.rc-progress {
  height: 3px;
  background: rgb(var(--rc-ink) / 0.12);
  border-radius: 2px;
  overflow: hidden;
}
.rc-progress i {
  display: block;
  height: 100%;
  background: rgb(var(--rc-ink));
  transform-origin: left;
}
.rc-flash {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-family: 'Big Shoulders Display', sans-serif;
  font-weight: 900;
  font-size: clamp(8rem, 40vw, 30rem);
  color: rgb(var(--rc-ink));
  mix-blend-mode: difference;
  pointer-events: none;
}
.rc-flash-enter-active {
  animation: rc-flash 0.9s both;
}
.rc-flash-leave-active {
  transition: opacity 0.2s;
}
.rc-flash-leave-to {
  opacity: 0;
}

.rc-cards {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-rows: repeat(3, 1fr);
  pointer-events: none;
}
.rc-card {
  align-self: center;
  justify-self: end;
  width: min(440px, calc(100% - 64px));
  margin-right: clamp(32px, 6vw, 96px);
  padding: 26px;
  border-radius: 22px;
  background: rgb(var(--rc-bg) / 0.72);
  backdrop-filter: blur(14px);
  box-shadow: inset 0 0 0 1px rgb(var(--rc-ink) / 0.1);
  opacity: 0.25;
  transform: translateY(30px);
  transition: opacity 0.6s, transform 0.6s;
  pointer-events: auto;
}
.rc-card.on {
  opacity: 1;
  transform: none;
}
.rc-card-k {
  font-size: 11px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
.rc-card[data-leg='swim'] .rc-card-k {
  color: rgb(var(--rc-swim));
}
.rc-card[data-leg='bike'] .rc-card-k {
  color: rgb(var(--rc-bike));
}
.rc-card[data-leg='run'] .rc-card-k {
  color: rgb(var(--rc-run));
}
.rc-card h2 {
  margin: 10px 0 12px;
  font-size: clamp(1.9rem, 4vw, 2.8rem);
  font-weight: 800;
  line-height: 0.95;
  text-transform: uppercase;
}
.rc-card p:last-child {
  font-size: 13px;
  line-height: 1.7;
  color: rgb(var(--rc-ink) / 0.75);
}
@media (max-width: 720px) {
  .rc-card {
    justify-self: center;
    margin: 0;
    align-self: start;
    margin-top: 14vh;
  }
  .rc-hud-stats {
    display: none;
  }
}

/* finish */
.rc-finish {
  position: relative;
  padding: 0 0 120px;
}
.rc-checker {
  height: 64px;
  background: conic-gradient(rgb(var(--rc-ink)) 25%, transparent 0 50%, rgb(var(--rc-ink)) 0 75%, transparent 0) 0 0 / 32px 32px;
  animation: rc-checker 2.4s linear infinite;
  opacity: 0.9;
}
.rc-ticker {
  overflow: hidden;
  border-block: 1px solid rgb(var(--rc-line));
  padding: 16px 0;
  font-size: 13px;
  text-transform: uppercase;
  letter-spacing: 0.12em;
}
.rc-ticker-track {
  display: flex;
  width: max-content;
  animation: rc-ticker 38s linear infinite;
}
.rc-ticker span {
  display: inline-flex;
  align-items: center;
  gap: 28px;
  padding-right: 28px;
  white-space: nowrap;
}
.rc-ticker i {
  font-style: normal;
  color: rgb(var(--rc-red));
}
.rc-finish-body {
  padding: 100px clamp(16px, 4vw, 48px) 0;
}
.rc-finish h2 {
  font-size: clamp(3.4rem, 12vw, 10rem);
  font-weight: 900;
  line-height: 0.85;
  text-transform: uppercase;
  margin-top: 14px;
}
.rc-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  justify-content: space-between;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid rgb(var(--rc-line));
  font-size: 11px;
  color: rgb(var(--rc-dim));
  text-transform: uppercase;
  letter-spacing: 0.12em;
}
.rc-foot nav {
  display: flex;
  gap: 20px;
}
.rc-foot a:hover {
  color: rgb(var(--rc-ink));
}

@keyframes rc-blink {
  50% {
    opacity: 0.2;
  }
}
@keyframes rc-rise {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}
@keyframes rc-lanes {
  to {
    background-position: 0 160px;
  }
}
@keyframes rc-athlete {
  0% {
    left: 0;
    background: rgb(var(--rc-swim));
  }
  18% {
    background: rgb(var(--rc-swim));
  }
  24% {
    background: rgb(var(--rc-bike));
  }
  70% {
    background: rgb(var(--rc-bike));
  }
  76% {
    background: rgb(var(--rc-run));
  }
  96%,
  100% {
    left: calc(100% - 13px);
    background: rgb(var(--rc-run));
  }
}
@keyframes rc-wave {
  to {
    transform: translateX(-300px);
  }
}
@keyframes rc-rope {
  to {
    background-position: 28px 0;
  }
}
@keyframes rc-road {
  to {
    background-position:
      0 0,
      50% 170px;
  }
}
@keyframes rc-spin {
  to {
    rotate: 360deg;
  }
}
@keyframes rc-flash {
  0% {
    opacity: 0;
    transform: scale(1.4) skewX(-12deg);
  }
  30% {
    opacity: 1;
    transform: none;
  }
  100% {
    opacity: 0;
    transform: scale(0.9);
  }
}
@keyframes rc-checker {
  to {
    background-position: 64px 0;
  }
}
@keyframes rc-ticker {
  to {
    transform: translateX(-50%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .rc *,
  .rc *::before {
    animation: none !important;
    transition: none !important;
  }
}
</style>
