<script setup lang="ts">
/**
 * Landing design "Zoom" (black, powers-of-ten, generalist). One frame that
 * zooms out as you scroll: one second on the watch, one rep against its
 * target, one session, one day, one week, one month, one season, one year.
 * Each scale is a different app screen; the current one shrinks into the
 * next as the wider view arrives. A log ruler on the side shows where you
 * are. On phones and with reduced motion the scales simply stack.
 */
import { APP_DARK, RECORDS } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Zoom · From one heartbeat to your whole season',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;700&display=swap' },
  ],
})

const LV = [
  { s: '1 second', tick: '1 s', h: 'One heartbeat.', p: 'Rep 2 of 3, 4:31 /km, heart rate 164. The watch knows the target because TriPlan sent it.' },
  { s: '4 minutes', tick: '4 min', h: 'One rep.', p: 'Every lap against the band it was meant to hit. In, out, or a touch quick.' },
  { s: '1 hour', tick: '1 h', h: 'One session.', p: 'Reps found on their own, power and heart rate per rep, drift, time in zone, two lines from the coach.' },
  { s: '1 day', tick: '1 d', h: 'One day.', p: 'Last night’s sleep and HRV against your own normal decide how hard today goes.' },
  { s: '1 week', tick: '1 wk', h: 'One week.', p: 'Drafted every Sunday, redrafted when life happens. Hard days never touch.' },
  { s: '1 month', tick: '1 mo', h: 'One month.', p: 'The calendar, your rhythm, where the hours went by sport.' },
  { s: '1 season', tick: '30 wk', h: 'One season.', p: 'Fitness building to race day, a race plan paced climb by climb.' },
  { s: '1 year', tick: '1 yr', h: 'One year.', p: 'Records, hours, the longest week. Wrapped and ready to share.' },
] as const

const sec = ref<HTMLElement | null>(null)
const g = ref(0)
const zoomOn = ref(true)
let raf = 0
function onScroll() {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(() => {
    const el = sec.value
    if (!el || !zoomOn.value) return
    const r = el.getBoundingClientRect()
    const p = Math.min(1, Math.max(0, -r.top / Math.max(1, el.offsetHeight - innerHeight)))
    const f = p * (LV.length - 1)
    const i = Math.floor(f)
    const t = Math.min(1, Math.max(0, (f - i - 0.3) / 0.4))
    g.value = i + t * t * (3 - 2 * t)
  })
}
function layer(i: number) {
  if (!zoomOn.value) return {}
  const d = g.value - i
  let scale = 1
  let op = 1
  if (d < 0) {
    scale = 1 + Math.min(1, -d) * 1.8
    op = Math.max(0, 1 + d * 1.6)
  } else {
    scale = Math.max(0.25, 1 - d * 0.7)
    op = Math.max(0, 1 - d * 1.5)
  }
  return { transform: `scale(${scale.toFixed(3)})`, opacity: op.toFixed(3), visibility: op < 0.01 ? 'hidden' : 'visible', pointerEvents: Math.abs(d) < 0.3 ? 'auto' : 'none' } as Record<string, string>
}
const cur = computed(() => Math.round(g.value))
let mq: MediaQueryList | undefined
const onMq = () => {
  zoomOn.value = !!mq?.matches
  onScroll()
}
function jump(i: number) {
  const el = sec.value
  if (!el) return
  const top = el.getBoundingClientRect().top + scrollY + (i / (LV.length - 1)) * (el.offsetHeight - innerHeight)
  scrollTo({ top, behavior: 'smooth' })
}
onMounted(() => {
  mq = window.matchMedia('(min-width: 900px) and (prefers-reduced-motion: no-preference)')
  mq.addEventListener('change', onMq)
  onMq()
  addEventListener('scroll', onScroll, { passive: true })
  addEventListener('resize', onScroll)
})
onBeforeUnmount(() => {
  mq?.removeEventListener('change', onMq)
  removeEventListener('scroll', onScroll)
  removeEventListener('resize', onScroll)
  cancelAnimationFrame(raf)
})
</script>

<template>
  <div class="zm" :style="APP_DARK">
    <header class="zm-bar">
      <NuxtLink to="/welcome" class="zm-logo"><i />Zoom</NuxtLink>
      <nav>
        <NuxtLink to="/welcome/features">Features</NuxtLink>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="zm-btn zm-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="zm-hero">
      <p class="zm-k">AI coaching · run · ride · tri</p>
      <h1>Every scale<br />of your training.<br /><span>One app.</span></h1>
      <p class="zm-lede">Most apps show you one zoom level: a workout, or a chart. TriPlan connects the heartbeat to the season, so a rough Tuesday night quietly changes Saturday, and Saturday shows up in July.</p>
      <p class="zm-scroll"><i />Scroll to zoom out</p>
    </section>

    <section ref="sec" class="zm-zoom" :class="{ on: zoomOn }" :style="{ height: zoomOn ? `${LV.length * 110}vh` : 'auto' }">
      <div class="zm-stage">
        <ol class="zm-ruler" aria-label="Scale">
          <li v-for="(l, i) in LV" :key="l.s" :class="{ on: cur === i, past: i < cur }">
            <button @click="jump(i)"><i />{{ l.tick }}</button>
          </li>
        </ol>
        <div class="zm-layers">
          <article v-for="(l, i) in LV" :key="l.s" class="zm-l" :class="`l${i}`" :style="layer(i)">
            <header class="zm-l-h">
              <span class="zm-s">{{ l.s }}</span>
              <h2>{{ l.h }}</h2>
              <p>{{ l.p }}</p>
            </header>
            <div class="zm-l-c">
              <template v-if="i === 0"><LandingAppWatch :size="290" :speed="12" /></template>
              <template v-else-if="i === 1"><LandingAppPlanActual :show="!zoomOn || cur >= 1" /></template>
              <template v-else-if="i === 2">
                <LandingAppTelemetry />
                <LandingAppZones :show="!zoomOn || cur >= 2" :decoupling="false" />
              </template>
              <template v-else-if="i === 3">
                <div class="zm-ring"><LandingAppRing strained :size="190" /></div>
                <LandingAppToday strained stack />
              </template>
              <template v-else-if="i === 4">
                <LandingAppWeek event="travel" ghosts :rows-below="600" />
              </template>
              <template v-else-if="i === 5"><LandingAppMonth :show="!zoomOn || cur >= 5" /></template>
              <template v-else-if="i === 6">
                <LandingAppFitness :show="!zoomOn || cur >= 6" />
                <LandingAppRacePlan :slider="false" :fuel="false" />
              </template>
              <template v-else>
                <LandingAppWrapped :width="250" />
                <div class="zm-recs"><LandingAppRecord v-for="r in RECORDS.slice(0, 2)" :key="r.label" :rec="r" /></div>
              </template>
            </div>
          </article>
        </div>
      </div>
    </section>

    <section class="zm-end">
      <p class="zm-k">Zoom in on yours</p>
      <h2>From the next heartbeat<br /><span>to race day.</span></h2>
      <NuxtLink to="/register" class="zm-btn">Request access</NuxtLink>
      <small>Free in beta · Garmin or intervals.icu</small>
    </section>

    <footer class="zm-foot">
      <span>Zoom · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.zm {
  --disp: 'Space Grotesk', 'Sora', sans-serif;
  --hi: #5ef0ff;
  min-height: 100vh;
  background: #000;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.zm-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px clamp(16px, 3vw, 40px);
}
.zm-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--disp);
  font-weight: 700;
  font-size: 22px;
}
.zm-logo i {
  position: relative;
  width: 18px;
  height: 18px;
  border: 2px solid var(--hi);
  border-radius: 50%;
}
.zm-logo i::after {
  content: '';
  position: absolute;
  inset: 4px;
  border: 1.5px solid var(--hi);
  border-radius: 50%;
}
.zm-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.zm-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--hi);
  color: #001a1d;
  font-weight: 700;
  font-size: 15px;
  transition: box-shadow 0.2s;
}
.zm-btn:hover {
  box-shadow: 0 0 40px -6px var(--hi);
}
.zm-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.zm-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 700;
  letter-spacing: -0.04em;
  line-height: 0.95;
}
h1 span,
h2 span {
  color: var(--hi);
}
.zm-hero {
  max-width: 1200px;
  margin: 0 auto;
  padding: 60px clamp(16px, 3vw, 40px) 80px;
}
h1 {
  margin: 18px 0 24px;
  font-size: clamp(52px, 8vw, 124px);
}
.zm-lede {
  max-width: 600px;
  font-size: 18px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.zm-scroll {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 50px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  color: var(--ap-mute);
}
.zm-scroll i {
  width: 30px;
  height: 30px;
  border: 1.5px solid var(--hi);
  border-radius: 50%;
  animation: zm-pulse 2s ease-out infinite;
}
@keyframes zm-pulse {
  from {
    transform: scale(1.6);
    opacity: 0;
  }
  50% {
    opacity: 1;
  }
  to {
    transform: scale(0.5);
    opacity: 0;
  }
}

/* ── zoom stage ── */
.zm-zoom.on .zm-stage {
  position: sticky;
  top: 0;
  height: 100vh;
  overflow: hidden;
}
.zm-stage {
  display: grid;
  grid-template-columns: 110px minmax(0, 1fr);
}
.zm-ruler {
  align-self: center;
  margin: 0;
  padding: 0 0 0 clamp(16px, 2vw, 30px);
  list-style: none;
  border-left: 0;
}
.zm-ruler li {
  position: relative;
}
.zm-ruler button {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: #4a4a4a;
  transition: color 0.3s;
}
.zm-ruler button i {
  width: 14px;
  height: 1px;
  background: currentColor;
  transition:
    width 0.3s,
    background 0.3s;
}
.zm-ruler li.past button {
  color: #8a8a8a;
}
.zm-ruler li.on button {
  color: var(--hi);
}
.zm-ruler li.on button i {
  width: 30px;
  background: var(--hi);
  box-shadow: 0 0 8px var(--hi);
}
.zm-layers {
  position: relative;
}
.zm-zoom.on .zm-l {
  position: absolute;
  inset: 0;
  will-change: transform, opacity;
}
.zm-l {
  display: grid;
  grid-template-columns: minmax(0, 0.7fr) minmax(0, 1.3fr);
  gap: 40px;
  align-items: center;
  padding: 0 clamp(16px, 4vw, 70px) 0 20px;
  transform-origin: 60% 50%;
}
.zm-s {
  display: inline-block;
  padding: 4px 10px;
  border: 1px solid var(--hi);
  border-radius: 99px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--hi);
}
.zm-l-h h2 {
  margin: 16px 0;
  font-size: clamp(44px, 5.4vw, 84px);
}
.zm-l-h p {
  max-width: 400px;
  font-size: 16px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.zm-l-c {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.l0 .zm-l-c,
.l7 .zm-l-c {
  flex-direction: row;
  align-items: center;
  justify-content: center;
}
.l0 .zm-l-c {
  filter: drop-shadow(0 0 60px rgba(94, 240, 255, 0.18));
}
.l3 .zm-l-c {
  flex-direction: row;
  align-items: center;
}
.l3 .zm-l-c > :last-child {
  flex: 1;
  min-width: 0;
}
.zm-ring {
  flex: none;
}
.zm-recs {
  display: grid;
  gap: 14px;
  width: 280px;
}

.zm-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 22px;
  padding: 160px 16px 140px;
  text-align: center;
}
.zm-end h2 {
  font-size: clamp(44px, 6vw, 92px);
}
.zm-end small {
  font-size: 13px;
  color: var(--ap-mute);
}
.zm-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 3vw, 40px);
  border-top: 1px solid #1a1a1a;
  font-size: 12px;
  color: var(--ap-mute);
}
.zm-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 899px), (prefers-reduced-motion: reduce) {
  .zm-stage {
    grid-template-columns: minmax(0, 1fr);
  }
  .zm-ruler {
    display: none;
  }
  .zm-l {
    grid-template-columns: minmax(0, 1fr);
    gap: 22px;
    padding: 60px clamp(16px, 4vw, 40px);
    border-top: 1px solid #1a1a1a;
  }
  .l3 .zm-l-c,
  .l7 .zm-l-c {
    flex-direction: column;
  }
  .zm-recs {
    width: 100%;
  }
}
@media (max-width: 560px) {
  .zm-bar nav a:not(.zm-btn) {
    display: none;
  }
}
</style>
