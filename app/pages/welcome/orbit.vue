<script setup lang="ts">
/**
 * Landing design "Orbit" (Second Wind's dial, rebuilt with the app's UI).
 * Your readiness sits at the centre; the week's sessions, drawn as the app's
 * session chips, orbit around it. When life happens they travel along the
 * ring to new days. Below: one session read back, then the season to race day.
 */
import { DEMO_DAYS, DEMO_EVENTS, placeWeek, type DemoEvent } from '~/utils/landing-demo'
import { APP_DARK, SEASON, coachLines, fmtMin, stepsFor } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Orbit · A week that turns around you',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Unbounded:wght@300;500;700&display=swap' },
  ],
})

const event = ref<DemoEvent['key']>('planned')
const sessions = computed(() => placeWeek('tri', event.value))
const blocked = computed(() => DEMO_EVENTS.find((e) => e.key === event.value)!.blocked)
const reply = computed(() => coachLines(event.value).at(-1)!)
const selected = ref('t3')
const sel = computed(() => sessions.value.find((s) => s.id === selected.value)!)

/* dial geometry: a 700px stage scaled to fit */
const STAGE = 700
const C = STAGE / 2
const ang = (d: number) => -90 + d * (360 / 7) + 360 / 14
// Two sessions in a day sit apart in both angle and radius so the chips never overlap.
const orbit = (d: number, s: number) => {
  const a = ang(d) + (s ? 10 : -10)
  return { transform: `rotate(${a}deg) translateX(${s ? 272 : 196}px) rotate(${-a}deg)` }
}
const r2 = (v: number) => Math.round(v * 100) / 100
function sector(d: number) {
  const a0 = ((-90 + d * (360 / 7) + 1.2) * Math.PI) / 180
  const a1 = ((-90 + (d + 1) * (360 / 7) - 1.2) * Math.PI) / 180
  const R = 322
  const r = 150
  const p = (a: number, rad: number) => `${r2(C + Math.cos(a) * rad)},${r2(C + Math.sin(a) * rad)}`
  return `M${p(a0, r)} L${p(a0, R)} A${R},${R} 0 0 1 ${p(a1, R)} L${p(a1, r)} A${r},${r} 0 0 0 ${p(a0, r)} Z`
}
const label = (d: number) => {
  const a = (ang(d) * Math.PI) / 180
  return { left: `${r2(C + Math.cos(a) * 346)}px`, top: `${r2(C + Math.sin(a) * 346)}px` }
}
const wrap = ref<HTMLElement | null>(null)
const scale = ref(1)
let ro: ResizeObserver | undefined

/* season */
const now = 1
const maxH = Math.max(...SEASON.map((s) => s.h))

onMounted(() => {
  ro = new ResizeObserver(([e]) => (scale.value = Math.min(1, (e?.contentRect.width ?? STAGE) / STAGE)))
  if (wrap.value) ro.observe(wrap.value)
})
onBeforeUnmount(() => ro?.disconnect())
</script>

<template>
  <div class="ob" :style="APP_DARK">
    <div class="ob-stars" aria-hidden="true" />
    <header class="ob-bar">
      <NuxtLink to="/welcome" class="ob-logo"><i />orbit</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="ob-btn ob-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="ob-hero">
      <div class="ob-copy">
        <p class="ob-k">AI triathlon coaching</p>
        <h1>A week that<br />turns <em>around you.</em></h1>
        <p class="ob-lede">Your recovery sits at the centre. Swim, bike and run sessions orbit it, and when life pulls on the week they travel to the days that still work, hard days kept apart.</p>
        <div class="ob-evs" role="group" aria-label="What happened">
          <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
        </div>
        <Transition name="ob-fade" mode="out-in">
          <div :key="event" class="ob-reply">
            <small>AI coach</small>
            <p>{{ reply.text }}</p>
            <span v-if="event !== 'planned'">Saved as a draft · accept it on the Plan page</span>
          </div>
        </Transition>
      </div>

      <div ref="wrap" class="ob-dial-wrap" :style="{ height: `${STAGE * scale}px` }">
        <div class="ob-dial" :class="{ dots: scale < 0.75 }" :style="{ width: `${STAGE}px`, height: `${STAGE}px`, transform: `scale(${scale})` }">
          <svg :viewBox="`0 0 ${STAGE} ${STAGE}`" class="ob-sectors">
            <circle :cx="C" :cy="C" r="232" class="ob-track" />
            <circle :cx="C" :cy="C" r="268" class="ob-track" />
            <path v-for="(d, i) in DEMO_DAYS" :key="d" :d="sector(i)" class="ob-sector" :class="{ blocked: blocked.includes(i), today: i === 1 }" />
          </svg>
          <span v-for="(d, i) in DEMO_DAYS" :key="'l' + d" class="ob-day" :class="{ today: i === 1 }" :style="label(i)">{{ d }}</span>
          <div class="ob-core">
            <LandingAppRing :strained="event === 'lowhrv'" :size="210" />
          </div>
          <button
            v-for="s in sessions"
            :key="s.id"
            class="ob-chip"
            :class="{ changed: s.changed && !s.dropped, dropped: s.dropped, sel: selected === s.id }"
            :style="{ ...orbit(s.d, s.s), '--sc': `var(--ap-${s.sport})` }"
            :aria-label="`${s.sport} ${s.title}`"
            @click="selected = s.id"
          >
            <span class="in">
              <span class="m"><b>{{ s.sport }}</b><i v-if="s.intensity === 'hard'" />{{ fmtMin(s.min) }}</span>
              <span class="t">{{ s.title }}</span>
            </span>
          </button>
        </div>
      </div>

      <Transition name="ob-fade" mode="out-in">
        <div :key="sel.id + sel.title + sel.d" class="ob-detail" :style="{ '--sc': `var(--ap-${sel.sport})` }">
          <p class="m"><b>{{ sel.sport }}</b> {{ DEMO_DAYS[sel.d] }} · {{ fmtMin(sel.min) }} <span v-if="sel.intensity === 'hard'">● key</span></p>
          <h3>{{ sel.title }}</h3>
          <LandingAppStructure :steps="stepsFor(sel)" :height="34" />
          <p class="hint">Tap any session on the ring.</p>
        </div>
      </Transition>
    </section>

    <section class="ob-sec">
      <LandingReveal class="ob-head">
        <p class="ob-k">After every session</p>
        <h2>It lands,<br /><em>and gets read.</em></h2>
        <p class="ob-body">Reps found on their own, held against the plan. Heart-rate drift, time in zone, and a debrief that says what it means for the rest of the week.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="ob-an">
        <LandingAppTelemetry glow />
        <LandingAppZones :show="shown" />
      </LandingReveal>
    </section>

    <section class="ob-sec">
      <LandingReveal class="ob-head">
        <p class="ob-k">The long view</p>
        <h2>Thirty-seven weeks<br /><em>to one morning.</em></h2>
        <p class="ob-body">Base, build, peak, taper, with a lighter week every fourth. Each week is drafted when it comes, from what actually happened in the last one.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="ob-season">
        <div class="ob-bars">
          <span
            v-for="w in SEASON"
            :key="w.w"
            class="ob-b"
            :class="[w.phase, { deload: w.deload, now: w.w === now }]"
            :style="{ height: shown ? `${(w.h / maxH) * 100}%` : '2%', transitionDelay: `${w.w * 0.025}s` }"
          />
          <span class="ob-race" :class="{ in: shown }">Race day</span>
        </div>
        <div class="ob-phases"><span>Base</span><span>Build</span><span>Peak</span><span>Taper</span></div>
        <p class="ob-you">● You are here: week 2, base</p>
      </LandingReveal>
    </section>

    <section class="ob-end">
      <h2>Step into<br /><em>the orbit.</em></h2>
      <NuxtLink to="/register" class="ob-btn">Request access</NuxtLink>
      <p>Free during the beta · works with Garmin or intervals.icu</p>
    </section>

    <footer class="ob-foot">
      <span>Orbit · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.ob {
  --disp: 'Unbounded', 'Sora', sans-serif;
  --glow: #8fd6ff;
  position: relative;
  min-height: 100vh;
  background: radial-gradient(120% 80% at 70% 10%, #13202b 0%, #08090b 55%) fixed;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.ob-stars {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    radial-gradient(1px 1px at 10% 20%, #fff8, transparent),
    radial-gradient(1px 1px at 30% 70%, #fff6, transparent),
    radial-gradient(1.5px 1.5px at 50% 40%, #fff9, transparent),
    radial-gradient(1px 1px at 70% 80%, #fff5, transparent),
    radial-gradient(1px 1px at 90% 30%, #fff7, transparent),
    radial-gradient(1px 1px at 20% 90%, #fff5, transparent),
    radial-gradient(1.5px 1.5px at 85% 60%, #fff8, transparent);
  background-size: 420px 420px;
  animation: ob-drift 120s linear infinite;
  opacity: 0.6;
}
@keyframes ob-drift {
  to {
    background-position: 420px 840px;
  }
}
.ob-bar {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.ob-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--disp);
  font-weight: 500;
  font-size: 20px;
  letter-spacing: 0.02em;
}
.ob-logo i {
  position: relative;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1.5px solid var(--glow);
}
.ob-logo i::after {
  content: '';
  position: absolute;
  top: -4px;
  left: 50%;
  width: 7px;
  height: 7px;
  margin-left: -3.5px;
  border-radius: 50%;
  background: var(--ap-accent);
  transform-origin: 3.5px 14px;
  animation: ob-spin 6s linear infinite;
}
@keyframes ob-spin {
  to {
    transform: rotate(360deg);
  }
}
.ob-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.ob-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: #08090b;
  font-weight: 600;
  font-size: 15px;
  transition: box-shadow 0.3s;
}
.ob-btn:hover {
  box-shadow: 0 0 40px -6px var(--glow);
}
.ob-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.ob-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--glow);
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 300;
  letter-spacing: -0.03em;
  line-height: 1.02;
}
h1 em,
h2 em {
  font-style: normal;
  font-weight: 700;
  background: linear-gradient(90deg, var(--glow), #c7f0d8);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
h1 {
  margin: 16px 0 20px;
  font-size: clamp(38px, 4.6vw, 68px);
}
h2 {
  margin: 12px 0 18px;
  font-size: clamp(32px, 4vw, 56px);
}
.ob-hero {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
  grid-template-areas: 'copy dial' 'detail dial';
  gap: 10px 40px;
  align-items: center;
  max-width: 1400px;
  margin: 0 auto;
  padding: 30px clamp(16px, 4vw, 48px) 0;
}
.ob-copy {
  grid-area: copy;
  align-self: end;
}
.ob-dial-wrap {
  grid-area: dial;
  position: relative;
  width: 100%;
  max-width: 700px;
  justify-self: center;
}
.ob-detail {
  grid-area: detail;
  align-self: start;
}
.ob-lede {
  max-width: 480px;
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.ob-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 26px 0 18px;
}
.ob-evs button {
  padding: 9px 16px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-size: 13px;
  color: var(--ap-ink2);
  background: rgba(255, 255, 255, 0.02);
  transition: all 0.3s;
}
.ob-evs button.on {
  border-color: var(--glow);
  color: var(--ap-ink);
  box-shadow: 0 0 22px -6px var(--glow);
}
.ob-reply {
  max-width: 460px;
  padding: 14px 16px;
  border-radius: 18px 18px 18px 6px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.ob-reply small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ob-reply p {
  margin: 4px 0 0;
  font-size: 14px;
  line-height: 1.5;
}
.ob-reply span {
  display: block;
  margin-top: 8px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  color: var(--ap-accent);
}
.ob-dial {
  position: absolute;
  top: 0;
  left: 50%;
  margin-left: -350px;
  transform-origin: 50% 0;
}
.ob-dial-wrap .ob-dial {
  left: 50%;
}
.ob-sectors {
  position: absolute;
  inset: 0;
  overflow: visible;
}
.ob-track {
  fill: none;
  stroke: rgba(143, 214, 255, 0.08);
  stroke-dasharray: 2 6;
}
.ob-sector {
  fill: rgba(255, 255, 255, 0.025);
  stroke: rgba(255, 255, 255, 0.06);
  transition: fill 0.6s;
}
.ob-sector.today {
  stroke: rgba(255, 255, 255, 0.3);
}
.ob-sector.blocked {
  fill: rgba(232, 146, 56, 0.12);
  stroke: rgba(232, 146, 56, 0.4);
}
.ob-day {
  position: absolute;
  transform: translate(-50%, -50%);
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ob-day.today {
  color: var(--ap-accent);
}
.ob-core {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 260px;
  height: 260px;
  margin: -130px 0 0 -130px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(143, 214, 255, 0.1), transparent 70%);
}
.ob-chip {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 0;
  height: 0;
  transition: transform 1.1s cubic-bezier(0.6, 0, 0.2, 1);
}
.ob-chip .in {
  position: absolute;
  left: -52px;
  top: -22px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  width: 104px;
  height: 44px;
  padding: 0 8px 0 10px;
  border-radius: 9px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  border-left: 3px solid var(--sc);
  text-align: left;
  box-shadow: 0 8px 24px -10px rgba(0, 0, 0, 0.8);
  transition:
    box-shadow 0.5s,
    opacity 0.5s,
    transform 0.3s;
}
.dots .ob-chip .in {
  left: -30px;
  top: -30px;
  width: 60px;
  height: 60px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--sc);
}
.dots .ob-chip .in > * {
  display: none;
}
.dots .ob-chip.sel .in {
  outline: 6px solid var(--ap-ink);
  outline-offset: 6px;
}
.ob-chip:hover .in {
  transform: scale(1.06);
}
.ob-chip.changed .in {
  box-shadow:
    0 0 0 1.5px var(--glow),
    0 0 24px -4px var(--glow);
}
.ob-chip.sel .in {
  border-color: var(--ap-ink);
  border-left-color: var(--sc);
}
.ob-chip.dropped .in {
  opacity: 0.25;
  border-style: dashed;
}
.ob-chip.dropped .t {
  text-decoration: line-through;
}
.ob-chip .m,
.ob-detail .m {
  display: flex;
  align-items: center;
  gap: 5px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ob-chip .m b,
.ob-detail .m b {
  color: var(--sc);
  font-weight: 600;
}
.ob-chip .m i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ap-accent);
}
.ob-chip .t {
  font-size: 11.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ob-detail {
  max-width: 460px;
  padding: 16px 18px;
  border-radius: 18px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  border-left: 3px solid var(--sc);
}
.ob-detail .m {
  font-size: 11px;
}
.ob-detail .m span {
  color: var(--ap-ink);
}
.ob-detail h3 {
  margin: 4px 0 12px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 20px;
}
.ob-detail .hint {
  margin: 10px 0 0;
  font-size: 11px;
  color: var(--ap-mute);
}
.ob-sec {
  position: relative;
  z-index: 1;
  max-width: 1200px;
  margin: 0 auto;
  padding: 130px clamp(16px, 4vw, 40px) 0;
}
.ob-head {
  max-width: 640px;
}
.ob-body {
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.ob-an {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
  gap: 20px;
  margin-top: 36px;
}
.ob-season {
  margin-top: 40px;
  padding: 26px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.ob-bars {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 200px;
}
.ob-b {
  flex: 1;
  border-radius: 3px 3px 0 0;
  transition: height 0.9s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ob-b.base {
  background: color-mix(in srgb, var(--ap-swim) 70%, transparent);
}
.ob-b.build {
  background: color-mix(in srgb, var(--ap-bike) 75%, transparent);
}
.ob-b.peak {
  background: color-mix(in srgb, var(--ap-run) 75%, transparent);
}
.ob-b.taper {
  background: color-mix(in srgb, var(--ap-ink) 50%, transparent);
}
.ob-b.deload {
  opacity: 0.45;
}
.ob-b.now {
  outline: 2px solid var(--ap-ink);
  outline-offset: 2px;
}
.ob-race {
  position: absolute;
  right: 0;
  top: -6px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-ink);
  opacity: 0;
  transition: opacity 0.6s 1.2s;
}
.ob-race.in {
  opacity: 1;
}
.ob-phases {
  display: grid;
  grid-template-columns: 14fr 14fr 6fr 3fr;
  margin-top: 10px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ob-you {
  margin: 16px 0 0;
  font-size: 13px;
  color: var(--ap-accent);
}
.ob-end {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 160px 16px 120px;
  text-align: center;
}
.ob-end h2 {
  margin-bottom: 22px;
}
.ob-end p {
  margin-top: 14px;
  font-size: 13px;
  color: var(--ap-mute);
}
.ob-foot {
  position: relative;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid var(--ap-line);
  font-size: 12px;
  color: var(--ap-mute);
}
.ob-foot nav {
  display: flex;
  gap: 18px;
}
.ob-fade-enter-active,
.ob-fade-leave-active {
  transition:
    opacity 0.3s,
    transform 0.3s;
}
.ob-fade-enter-from,
.ob-fade-leave-to {
  opacity: 0;
  transform: translateY(6px);
}
@media (max-width: 1000px) {
  .ob-hero {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'copy' 'dial' 'detail';
  }
  .ob-an {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 560px) {
  .ob-bar nav a:first-child {
    display: none;
  }
  .ob-sec {
    padding-top: 100px;
  }
  .ob-season {
    padding: 18px 14px;
  }
  .ob-bars {
    gap: 2px;
    height: 150px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ob-chip,
  .ob-stars,
  .ob-logo i::after {
    transition: none;
    animation: none;
  }
}
</style>
