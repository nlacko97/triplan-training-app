<script setup lang="ts">
/**
 * Landing design 5, "Legwork" (triathlon). A toy box. The week is an
 * isometric board where each day's sessions stack into a tower (height =
 * minutes). Press a life event and the blocks hop to new days. Session reps
 * are blocks too, and recovery is a battery tower that fills and drains.
 */
import { DEMO_DAYS, DEMO_EVENTS, demoSession, placeWeek, weekChanges, weekMinutes, type DemoEvent } from '~/utils/landing-demo'

definePageMeta({ layout: false })
useHead({
  title: 'Legwork · We do the legwork',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&display=swap' },
  ],
})

const event = ref<DemoEvent['key']>('planned')
const sessions = computed(() => placeWeek('tri', event.value))
const changes = computed(() => weekChanges('tri', event.value))
const blocked = computed(() => DEMO_EVENTS.find((e) => e.key === event.value)!.blocked)
const total = computed(() => weekMinutes(sessions.value))

const TILE = 72
const GAP = 12
const H = (min: number) => Math.max(14, min * 0.42)
/** Blocks on a day stack: slot 1 sits on top of slot 0. */
const placed = computed(() => {
  const live = sessions.value.filter((s) => !s.dropped)
  return sessions.value.map((s) => {
    const below = s.s === 1 ? live.find((o) => o.d === s.d && o.s === 0) : undefined
    const z = s.dropped ? 0 : below ? H(below.min) : 0
    return { ...s, x: s.d * (TILE + GAP), z, h: s.dropped ? 6 : H(s.min) }
  })
})

/* fit the fixed-size board to narrow screens */
const wrap = ref<HTMLElement | null>(null)
const k = ref(1)
let ro: ResizeObserver | undefined

/* reps as blocks */
const session = demoSession()
const reps = [1, 2, 3].map((r) => {
  const pts = session.filter((p) => p.rep === r)
  const avg = (f: 'power' | 'hr') => Math.round(pts.reduce((a, p) => a + p[f], 0) / pts.length)
  return { r, power: avg('power'), hr: avg('hr'), last: Math.round(pts.slice(-6).reduce((a, p) => a + p.hr, 0) / 6) }
})

/* battery */
const states = [
  { n: 9, label: 'Charged', note: 'HRV above baseline, slept 7h40. Go hard as planned.', tone: 'g' },
  { n: 6, label: 'Okay', note: 'Normal day. The plan stands, keep the easy days easy.', tone: 'y' },
  { n: 3, label: 'Running low', note: 'HRV −14%, resting HR +5. Today becomes easy.', tone: 'r' },
]
const st = ref(0)
let timer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  ro = new ResizeObserver(([e]) => (k.value = Math.min(1, (e?.contentRect.width ?? 700) / 700)))
  if (wrap.value) ro.observe(wrap.value)
  timer = setInterval(() => (st.value = (st.value + 1) % states.length), 2800)
})
onBeforeUnmount(() => {
  ro?.disconnect()
  clearInterval(timer)
})
</script>

<template>
  <div class="lw">
    <header class="lw-bar">
      <NuxtLink to="/welcome" class="lw-logo"><span>L</span>egwork</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="lw-btn lw-btn--sm">Get in</NuxtLink>
      </nav>
    </header>

    <section class="lw-hero">
      <div class="lw-copy">
        <span class="lw-sticker">Triathlon coach · beta</span>
        <h1>We do the <span class="u">legwork.</span><br />You do the <span class="r">leg work.</span></h1>
        <p>Your AI coach builds the week, reads every swim, ride and run, and rebuilds the plan when life knocks it over. You just train.</p>
      </div>

      <div class="lw-play">
        <div class="lw-evs">
          <button v-for="e in DEMO_EVENTS" :key="e.key" class="lw-key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
        </div>
        <div ref="wrap" class="lw-stage" :style="{ height: 330 * k + 'px' }">
          <div class="lw-scale" :style="{ transform: `scale(${k})` }">
            <div class="lw-plane">
              <div v-for="(d, i) in DEMO_DAYS" :key="d" class="lw-tile" :class="{ blocked: blocked.includes(i) }" :style="{ left: i * (TILE + GAP) + 'px' }">
                <span>{{ d }}</span>
              </div>
              <div
                v-for="b in placed"
                :key="b.id"
                class="lw-blk"
                :class="{ dropped: b.dropped }"
                :data-sport="b.sport"
                :style="{ transform: `translate3d(${b.x}px, 0, ${b.z}px)`, '--h': b.h + 'px' }"
              >
                <div :key="`${b.d}-${b.s}-${b.title}`" class="lw-lift" :class="{ hop: b.changed }">
                  <i class="f-top"><b v-if="b.intensity === 'hard'">!</b></i>
                  <i class="f-front" />
                  <i class="f-side" />
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="lw-readout">
          <b>{{ Math.floor(total / 60) }}h{{ String(total % 60).padStart(2, '0') }}</b>
          <TransitionGroup name="lw-li" tag="ul">
            <li v-for="(c, i) in changes.length ? changes : ['Taller towers = bigger days. Press a button and watch the week rebuild itself.']" :key="event + i">{{ c }}</li>
          </TransitionGroup>
        </div>
        <div class="lw-legend"><span data-s="swim">Swim</span><span data-s="bike">Bike</span><span data-s="run">Run</span><span data-s="strength">Gym</span><span class="hard">! hard</span></div>
      </div>
    </section>

    <section class="lw-sec">
      <div class="lw-copy">
        <h2>Every session,<br /><span class="u">taken apart.</span></h2>
        <p>It finds the real reps, not the auto-laps, checks how your heart rate behaved, and tells you in two sentences what it means for next week.</p>
      </div>
      <div class="lw-card lw-reps">
        <div class="lw-card-head"><b>Bike · 3 × 12′ threshold</b><span>Tue 1h10</span></div>
        <div class="lw-rep-row">
          <div v-for="r in reps" :key="r.r" class="lw-rep">
            <div class="lw-rep-blk" :style="{ height: (r.power / 260) * 160 + 'px' }"><span>{{ r.power }} W</span></div>
            <small>Rep {{ r.r }}</small>
            <small class="hr">{{ r.last }} bpm</small>
          </div>
        </div>
        <p class="lw-bubble">“Same power every rep, heart rate +4 on the last. Solid. Next week: 3 × 15′.”</p>
      </div>
    </section>

    <section class="lw-sec lw-sec--flip">
      <div class="lw-copy">
        <h2>Your recovery,<br /><span class="r">as a battery.</span></h2>
        <p>Heart-rate variability, resting heart rate and sleep, against your own 60-day normal. When the battery runs low, the day gets easier before you get hurt.</p>
      </div>
      <div class="lw-card lw-batt" :data-tone="states[st]!.tone">
        <div class="lw-tower">
          <i v-for="n in 10" :key="n" :class="{ on: 11 - n <= states[st]!.n }" />
        </div>
        <div>
          <Transition name="lw-sw" mode="out-in">
            <div :key="st">
              <b class="lw-batt-l">{{ states[st]!.label }}</b>
              <p>{{ states[st]!.note }}</p>
            </div>
          </Transition>
        </div>
      </div>
    </section>

    <section class="lw-cards">
      <article class="lw-card"><b>⌚</b><h3>On your wrist</h3><p>Accept the week and every session lands on your Garmin with paces, power and HR caps.</p></article>
      <article class="lw-card"><b>💬</b><h3>Ask anything</h3><p>“Can I race Saturday?” It answers from your data, then changes the plan if you say yes.</p></article>
      <article class="lw-card"><b>📓</b><h3>It remembers</h3><p>Injuries, test results, the hotel without a pool. A notebook you can read and edit.</p></article>
    </section>

    <section class="lw-end">
      <h2>Ready when<br />your legs are.</h2>
      <NuxtLink to="/register" class="lw-btn">Get an invite</NuxtLink>
    </section>

    <footer class="lw-foot">
      <span>© {{ new Date().getFullYear() }} Legwork</span>
      <nav>
        <NuxtLink to="/privacy">Privacy</NuxtLink>
        <NuxtLink to="/terms">Terms</NuxtLink>
        <NuxtLink to="/legal">Company</NuxtLink>
      </nav>
    </footer>
  </div>
</template>

<style scoped>
.lw {
  --bg: 244 236 220;
  --ink: 28 24 22;
  --mid: 104 94 84;
  --swim: 38 98 230;
  --bike: 52 186 92;
  --run: 245 82 54;
  --strength: 150 104 230;
  --sun: 255 196 40;
  background: rgb(var(--bg));
  color: rgb(var(--ink));
  font-family: 'Bricolage Grotesque', system-ui, sans-serif;
  overflow-x: clip;
  min-height: 100dvh;
}
.lw :where(h1, h2, h3, .lw-logo) {
  font-weight: 800;
  letter-spacing: -0.03em;
  font-variation-settings: 'opsz' 96;
}
.lw .u {
  box-shadow: inset 0 -0.32em 0 rgb(var(--sun));
}
.lw .r {
  color: rgb(var(--run));
}
.lw-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 18px clamp(16px, 4vw, 48px);
}
.lw-logo {
  display: flex;
  align-items: center;
  font-size: 26px;
}
.lw-logo span {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  margin-right: 2px;
  background: rgb(var(--run));
  color: white;
  border: 2.5px solid rgb(var(--ink));
  border-radius: 10px;
  box-shadow: 3px 3px 0 rgb(var(--ink));
  transform: rotate(-6deg);
}
.lw-bar nav {
  display: flex;
  gap: 16px;
  align-items: center;
  font-weight: 600;
}
.lw-btn,
.lw-key {
  display: inline-block;
  padding: 16px 26px;
  border: 2.5px solid rgb(var(--ink));
  border-radius: 16px;
  background: rgb(var(--sun));
  font-weight: 800;
  box-shadow: 0 6px 0 rgb(var(--ink));
  transition:
    transform 0.1s,
    box-shadow 0.1s,
    background 0.2s;
}
.lw-btn:active,
.lw-key:active,
.lw-key.on {
  transform: translateY(5px);
  box-shadow: 0 1px 0 rgb(var(--ink));
}
.lw-btn--sm {
  padding: 8px 14px;
  border-radius: 12px;
  box-shadow: 0 4px 0 rgb(var(--ink));
}
.lw-key {
  padding: 10px 14px;
  font-size: 14px;
  background: white;
  border-radius: 12px;
  box-shadow: 0 5px 0 rgb(var(--ink));
}
.lw-key.on {
  background: rgb(var(--sun));
}

.lw-hero,
.lw-sec {
  display: grid;
  gap: 40px;
  align-items: center;
  padding: clamp(28px, 6vw, 80px) clamp(16px, 4vw, 48px);
}
@media (min-width: 1080px) {
  .lw-hero {
    grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
  }
  .lw-sec {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .lw-sec--flip .lw-copy {
    order: 2;
  }
}
.lw-sticker {
  display: inline-block;
  padding: 6px 12px;
  border: 2px solid rgb(var(--ink));
  border-radius: 99px;
  background: white;
  font-weight: 700;
  font-size: 13px;
  transform: rotate(-3deg);
}
.lw h1 {
  font-size: clamp(3rem, 7vw, 6.2rem);
  line-height: 0.95;
  margin: 20px 0 22px;
}
.lw-copy p {
  font-size: 18px;
  line-height: 1.5;
  max-width: 40ch;
  color: rgb(var(--mid));
}
.lw-play {
  min-width: 0;
  padding: 20px;
  border: 2.5px solid rgb(var(--ink));
  border-radius: 28px;
  background: rgb(255 250 240);
  box-shadow: 8px 8px 0 rgb(var(--ink));
}
.lw-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.lw-stage {
  margin: 10px 0 0;
  overflow: visible;
}
.lw-scale {
  width: 700px;
  height: 330px;
  transform-origin: top left;
}
.lw-plane {
  position: relative;
  width: 576px;
  height: 72px;
  transform-style: preserve-3d;
  transform: translate(64px, 200px) rotateX(58deg) rotateZ(-32deg);
}
.lw-tile {
  position: absolute;
  top: 0;
  width: 72px;
  height: 72px;
  border: 2.5px solid rgb(var(--ink));
  border-radius: 10px;
  background: white;
  transition: background 0.4s;
}
.lw-tile span {
  position: absolute;
  bottom: -30px;
  left: 4px;
  font-weight: 800;
  font-size: 14px;
  transform: rotate(32deg);
  transform-origin: left;
}
.lw-tile.blocked {
  background: repeating-linear-gradient(45deg, rgb(var(--run) / 0.15) 0 6px, white 6px 12px);
}
.lw-blk {
  position: absolute;
  top: 8px;
  left: 8px;
  width: 56px;
  height: 56px;
  transform-style: preserve-3d;
  transition:
    transform 0.9s cubic-bezier(0.5, 1.6, 0.4, 1),
    opacity 0.5s;
}
.lw-blk.dropped {
  opacity: 0;
}
.lw-lift {
  position: absolute;
  inset: 0;
  transform-style: preserve-3d;
}
.lw-lift.hop {
  animation: lw-hop 0.9s cubic-bezier(0.3, 0, 0.3, 1);
}
.lw-lift i {
  position: absolute;
  display: block;
  border: 2px solid rgb(var(--ink));
  --c: var(--run);
}
.lw-blk[data-sport='swim'] i {
  --c: var(--swim);
}
.lw-blk[data-sport='bike'] i {
  --c: var(--bike);
}
.lw-blk[data-sport='strength'] i {
  --c: var(--strength);
}
.f-top {
  inset: 0;
  background: rgb(var(--c));
  transform: translateZ(var(--h));
  border-radius: 4px;
  display: grid !important;
  place-items: center;
}
.f-top b {
  color: white;
  font-size: 26px;
  font-weight: 800;
  transform: rotate(32deg);
}
.f-front {
  left: 0;
  top: 56px;
  width: 56px;
  height: var(--h);
  background: color-mix(in srgb, rgb(var(--c)) 72%, black);
  transform-origin: top;
  transform: rotateX(90deg);
}
.f-side {
  left: 56px;
  top: 0;
  width: var(--h);
  height: 56px;
  background: color-mix(in srgb, rgb(var(--c)) 55%, black);
  transform-origin: left;
  transform: rotateY(-90deg);
}
.lw-readout {
  display: grid;
  gap: 8px;
  margin-top: 10px;
  padding-top: 14px;
  border-top: 2px dashed rgb(var(--ink) / 0.3);
}
.lw-readout b {
  font-size: 32px;
  font-weight: 800;
}
.lw-readout ul {
  display: grid;
  gap: 4px;
  min-height: 90px;
}
.lw-readout li {
  font-size: 15px;
  padding-left: 22px;
  position: relative;
}
.lw-readout li::before {
  content: '→';
  position: absolute;
  left: 0;
  font-weight: 800;
  color: rgb(var(--run));
}
.lw-li-enter-active {
  transition: all 0.4s cubic-bezier(0.3, 1.5, 0.5, 1);
}
.lw-li-enter-from {
  opacity: 0;
  transform: translateY(10px) scale(0.95);
}
.lw-li-leave-active {
  display: none;
}
.lw-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 12px;
  font-size: 13px;
  font-weight: 700;
}
.lw-legend span::before {
  content: '';
  display: inline-block;
  width: 12px;
  height: 12px;
  margin-right: 5px;
  vertical-align: -1px;
  border: 2px solid rgb(var(--ink));
  border-radius: 3px;
}
.lw-legend [data-s='swim']::before {
  background: rgb(var(--swim));
}
.lw-legend [data-s='bike']::before {
  background: rgb(var(--bike));
}
.lw-legend [data-s='run']::before {
  background: rgb(var(--run));
}
.lw-legend [data-s='strength']::before {
  background: rgb(var(--strength));
}
.lw-legend .hard::before {
  display: none;
}

.lw h2 {
  font-size: clamp(2.6rem, 5.6vw, 4.8rem);
  line-height: 0.95;
  margin-bottom: 18px;
}
.lw-card {
  padding: 24px;
  border: 2.5px solid rgb(var(--ink));
  border-radius: 24px;
  background: white;
  box-shadow: 6px 6px 0 rgb(var(--ink));
}
.lw-card-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-weight: 700;
}
.lw-card-head span {
  color: rgb(var(--mid));
}
.lw-rep-row {
  display: flex;
  gap: 18px;
  align-items: flex-end;
  height: 220px;
  margin: 20px 0 12px;
  padding-bottom: 6px;
  border-bottom: 2.5px solid rgb(var(--ink));
}
.lw-rep {
  flex: 1;
  display: grid;
  justify-items: center;
  gap: 4px;
}
.lw-rep-blk {
  width: 100%;
  display: grid;
  place-items: start center;
  padding-top: 10px;
  background: rgb(var(--bike));
  border: 2.5px solid rgb(var(--ink));
  border-radius: 10px 10px 4px 4px;
  box-shadow: inset -10px 0 0 rgb(0 0 0 / 0.18);
  color: white;
  font-weight: 800;
  animation: lw-grow 1s cubic-bezier(0.3, 1.5, 0.5, 1) both;
}
.lw-rep:nth-child(2) .lw-rep-blk {
  animation-delay: 0.12s;
}
.lw-rep:nth-child(3) .lw-rep-blk {
  animation-delay: 0.24s;
}
.lw-rep small {
  font-weight: 700;
}
.lw-rep small.hr {
  color: rgb(var(--run));
}
.lw-bubble {
  position: relative;
  margin-top: 16px;
  padding: 14px 16px;
  border: 2.5px solid rgb(var(--ink));
  border-radius: 16px 16px 16px 4px;
  background: rgb(var(--sun));
  font-weight: 600;
  font-size: 17px;
}
.lw-batt {
  display: flex;
  gap: 26px;
  align-items: center;
  --tone: var(--bike);
}
.lw-batt[data-tone='y'] {
  --tone: var(--sun);
}
.lw-batt[data-tone='r'] {
  --tone: var(--run);
}
.lw-tower {
  display: grid;
  gap: 5px;
  width: 92px;
  padding: 8px;
  border: 2.5px solid rgb(var(--ink));
  border-radius: 14px;
  position: relative;
}
.lw-tower::before {
  content: '';
  position: absolute;
  top: -12px;
  left: 30%;
  right: 30%;
  height: 9px;
  border: 2.5px solid rgb(var(--ink));
  border-bottom: 0;
  border-radius: 6px 6px 0 0;
}
.lw-tower i {
  height: 18px;
  border: 2px solid rgb(var(--ink) / 0.15);
  border-radius: 5px;
  transition:
    background 0.35s,
    border-color 0.35s,
    transform 0.35s;
}
.lw-tower i.on {
  background: rgb(var(--tone));
  border-color: rgb(var(--ink));
  transform: scaleX(1.04);
}
.lw-batt-l {
  font-size: 34px;
  font-weight: 800;
  color: rgb(var(--ink));
}
.lw-batt p {
  margin-top: 6px;
  font-size: 17px;
  color: rgb(var(--mid));
}
.lw-sw-enter-active,
.lw-sw-leave-active {
  transition: all 0.3s;
}
.lw-sw-enter-from {
  opacity: 0;
  transform: translateY(10px);
}
.lw-sw-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}
.lw-cards {
  display: grid;
  gap: 20px;
  padding: 20px clamp(16px, 4vw, 48px) 60px;
}
@media (min-width: 900px) {
  .lw-cards {
    grid-template-columns: repeat(3, 1fr);
  }
}
.lw-cards .lw-card:nth-child(2) {
  transform: rotate(1.2deg);
}
.lw-cards .lw-card:nth-child(3) {
  transform: rotate(-1deg);
}
.lw-cards b {
  font-size: 30px;
}
.lw-cards h3 {
  font-size: 26px;
  margin: 8px 0;
}
.lw-cards p {
  color: rgb(var(--mid));
  line-height: 1.5;
}
.lw-end {
  padding: clamp(80px, 12vw, 150px) clamp(16px, 4vw, 48px);
  text-align: center;
}
.lw-end h2 {
  font-size: clamp(3.2rem, 9vw, 8rem);
  margin-bottom: 34px;
}
.lw-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 20px clamp(16px, 4vw, 48px);
  border-top: 2.5px solid rgb(var(--ink));
  font-weight: 600;
  font-size: 14px;
}
.lw-foot nav {
  display: flex;
  gap: 18px;
}
@keyframes lw-hop {
  0% {
    transform: translateZ(0);
  }
  40% {
    transform: translateZ(90px);
  }
  100% {
    transform: translateZ(0);
  }
}
@keyframes lw-grow {
  from {
    transform: scaleY(0);
    transform-origin: bottom;
  }
}
@media (prefers-reduced-motion: reduce) {
  .lw *,
  .lw *::before {
    animation: none !important;
    transition: none !important;
  }
}
</style>
