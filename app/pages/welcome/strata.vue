<script setup lang="ts">
/**
 * Landing design "Strata" (light, sand). Your training history as rock: one
 * layer per week, thickness = hours, the front face banded by swim / bike /
 * run share. Hover a layer to read it. Below: the month that made the top
 * layers, the records pressed into them, fitness built under the weight, and
 * the next layer, drafted when life changes.
 */
import { DEMO_EVENTS, type DemoEvent } from '~/utils/landing-demo'
import { APP_LIGHT, RECORDS, SEASON } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Strata · Training, in layers',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Climate+Crisis&family=Familjen+Grotesk:ital,wght@0,500;0,700;1,500&display=swap' },
  ],
})

/* 16 weeks of layers, oldest at the bottom */
const LAYERS = (() => {
  let x = 31
  const r = () => ((x = (x * 16807) % 2147483647) % 1000) / 1000
  return SEASON.slice(0, 16).map((w, i) => {
    const swim = 0.16 + r() * 0.08
    const run = 0.24 + r() * 0.08
    return { i, wk: i + 1, h: w.h, deload: w.deload, swim, bike: 1 - swim - run, run, t: Math.round(w.h * 2.1) }
  })
})()
const zOf = LAYERS.reduce<number[]>((acc, l, i) => [...acc, (acc[i - 1] ?? 0) + (i ? LAYERS[i - 1]!.t + 3 : 0)], [])
const hover = ref<number | null>(15)
const cur = computed(() => LAYERS[hover.value ?? 15]!)
const pct = (v: number) => Math.round(v * 100)

/* scroll lifts the top layer off the stack */
const lift = ref(0)
const hero = ref<HTMLElement | null>(null)
function onScroll() {
  const r = hero.value?.getBoundingClientRect()
  if (r) lift.value = Math.min(1, Math.max(0, -r.top / (r.height * 0.6)))
}

const event = ref<DemoEvent['key']>('busy')
const accepted = ref(false)
watch(event, () => (accepted.value = false))

onMounted(() => addEventListener('scroll', onScroll, { passive: true }))
onBeforeUnmount(() => removeEventListener('scroll', onScroll))
</script>

<template>
  <div class="sa" :style="APP_LIGHT">
    <header class="sa-bar">
      <NuxtLink to="/welcome" class="sa-logo">STRATA</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="sa-btn sa-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section ref="hero" class="sa-hero">
      <div class="sa-copy">
        <p class="sa-k">AI coaching · built on your history</p>
        <h1>Every week<br />leaves a <em>layer.</em></h1>
        <p class="sa-lede">Sixteen weeks of training, stacked: thicker for the big weeks, thinner for the easy ones, banded by swim, bike and run. A coach that reads the whole stack plans the next layer better than one that only sees today.</p>
        <div class="sa-read">
          <p class="sa-read-k">{{ hover === 15 ? 'This week' : `Week ${cur.wk}` }}{{ cur.deload ? ' · lighter week' : '' }}</p>
          <p class="sa-read-v">{{ cur.h }}<small> h</small></p>
          <div class="sa-share">
            <span :style="{ flex: cur.swim, background: 'var(--ap-swim)' }" /><span :style="{ flex: cur.bike, background: 'var(--ap-bike)' }" /><span :style="{ flex: cur.run, background: 'var(--ap-run)' }" />
          </div>
          <p class="sa-read-s">swim {{ pct(cur.swim) }}% · bike {{ pct(cur.bike) }}% · run {{ pct(cur.run) }}%</p>
        </div>
        <NuxtLink to="/register" class="sa-btn">Request access</NuxtLink>
      </div>
      <div class="sa-stage" @pointerleave="hover = 15">
        <div class="sa-iso">
          <div
            v-for="(l, i) in LAYERS"
            :key="l.i"
            class="sa-layer"
            :class="{ on: hover === i, top: i === 15 }"
            :style="{ '--z': `${zOf[i]! + (i === 15 ? lift * 140 : 0)}px`, '--t': `${l.t}px`, '--s1': `${pct(l.swim)}%`, '--s2': `${pct(l.swim + l.bike)}%`, animationDelay: `${i * 0.06}s` }"
            @pointerenter="hover = i"
          >
            <div class="f-top" />
            <div class="f-front" />
            <div class="f-side" />
          </div>
        </div>
        <p class="sa-legend">1 layer = 1 week · thickness = hours · hover to read</p>
      </div>
    </section>

    <section class="sa-sec sa-split">
      <LandingReveal class="sa-head">
        <p class="sa-k">01 · Sediment</p>
        <h2>A month,<br /><em>day by day.</em></h2>
        <p class="sa-body">Each layer is made of days. The calendar shows them with their sports and each week’s total, pulled from Garmin or intervals.icu, never typed in by hand.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }"><LandingAppMonth :show="shown" /></LandingReveal>
    </section>

    <section class="sa-sec">
      <LandingReveal class="sa-head">
        <p class="sa-k">02 · Fossils</p>
        <h2>Your best days,<br /><em>pressed into the rock.</em></h2>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="sa-recs">
        <LandingAppRecord v-for="r in RECORDS" :key="r.label" :rec="r" :show="shown" class="sa-fossil" />
      </LandingReveal>
    </section>

    <section class="sa-sec sa-split sa-split--r">
      <LandingReveal v-slot="{ shown }"><LandingAppFitness :show="shown" /></LandingReveal>
      <LandingReveal class="sa-head">
        <p class="sa-k">03 · Pressure</p>
        <h2>Weight on top<br /><em>makes you harder.</em></h2>
        <p class="sa-body">Fitness is the slow sum of the layers; fatigue is the last few. Form is the gap between them, and the coach keeps it where it should be for the week you’re in.</p>
      </LandingReveal>
    </section>

    <section class="sa-sec">
      <LandingReveal class="sa-head">
        <p class="sa-k">04 · The next layer</p>
        <h2>Drafted for the week<br /><em>you actually have.</em></h2>
      </LandingReveal>
      <div class="sa-evs">
        <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
      </div>
      <div class="sa-week">
        <LandingAppWeek :event="event" :ghosts="!accepted" />
        <LandingAppChat :event="event" :accepted="accepted" @accept="accepted = true" />
      </div>
    </section>

    <section class="sa-end">
      <h2>Start your<br /><em>next layer.</em></h2>
      <NuxtLink to="/register" class="sa-btn">Request access</NuxtLink>
      <p>Triathlon, running or cycling · free during the beta</p>
    </section>

    <footer class="sa-foot">
      <span>Strata · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.sa {
  --disp: 'Familjen Grotesk', 'Sora', sans-serif;
  --clay: #b5532d;
  --sand: #efe5d4;
  --sand-2: #e3d4bb;
  --sand-3: #cdb894;
  min-height: 100vh;
  background: var(--sand);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.sa-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.sa-logo {
  font-family: 'Climate Crisis', var(--disp);
  font-size: 22px;
  letter-spacing: 0.02em;
  color: var(--clay);
}
.sa-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.sa-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: var(--sand);
  font-weight: 600;
  font-size: 15px;
  transition: background 0.25s;
}
.sa-btn:hover {
  background: var(--clay);
}
.sa-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.sa-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--clay);
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 700;
  letter-spacing: -0.035em;
  line-height: 0.95;
}
h1 em,
h2 em {
  font-weight: 500;
  font-style: italic;
  color: var(--clay);
}
h1 {
  margin: 16px 0 22px;
  font-size: clamp(52px, 7vw, 112px);
}
h2 {
  margin: 12px 0 18px;
  font-size: clamp(40px, 5vw, 76px);
}
.sa-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 30px;
  align-items: center;
  max-width: 1360px;
  min-height: calc(100vh - 80px);
  margin: 0 auto;
  padding: 10px clamp(16px, 4vw, 48px) 40px;
}
.sa-lede {
  max-width: 540px;
  font-size: 17px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.sa-read {
  max-width: 340px;
  margin: 26px 0 30px;
  padding: 16px 18px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.55);
  border: 1px solid var(--sand-3);
}
.sa-read-k {
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.sa-read-v {
  margin: 4px 0 10px;
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 34px;
}
.sa-read-v small {
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  font-size: 13px;
  color: var(--ap-mute);
}
.sa-share {
  display: flex;
  gap: 2px;
  height: 8px;
  border-radius: 4px;
  overflow: hidden;
}
.sa-share span {
  transition: flex 0.5s;
}
.sa-read-s {
  margin: 8px 0 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--ap-mute);
}
.sa-stage {
  position: relative;
  height: 640px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  perspective: 1800px;
}
.sa-iso {
  --S: 280px;
  position: relative;
  width: var(--S);
  height: var(--S);
  margin-bottom: 40px;
  transform-style: preserve-3d;
  transform: rotateX(60deg) rotateZ(-40deg);
  animation: sa-sway 14s ease-in-out infinite;
}
@keyframes sa-sway {
  50% {
    transform: rotateX(60deg) rotateZ(-28deg);
  }
}
.sa-layer {
  position: absolute;
  inset: 0;
  transform-style: preserve-3d;
  transform: translateZ(var(--z));
  transition: transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1);
  /* backwards, not both: a lingering opacity would flatten the 3D faces */
  animation: sa-settle 1s cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
  cursor: pointer;
}
@keyframes sa-settle {
  from {
    transform: translateZ(calc(var(--z) + 300px));
  }
}
.sa-layer.on {
  transform: translateZ(calc(var(--z) + 14px));
}
.f-top {
  position: absolute;
  inset: 0;
  transform: translateZ(var(--t));
  background:
    radial-gradient(rgba(0, 0, 0, 0.05) 1px, transparent 1px) 0 0 / 6px 6px,
    linear-gradient(135deg, #f6eddc, var(--sand-2));
  border: 1px solid rgba(120, 90, 50, 0.18);
}
.sa-layer.top .f-top {
  background: linear-gradient(135deg, #fff8ea, #f1e2c6);
  box-shadow: 0 0 0 2px var(--clay) inset;
}
.f-front {
  position: absolute;
  left: 0;
  top: var(--S);
  width: var(--S);
  height: var(--t);
  transform-origin: top;
  transform: rotateX(90deg);
  background: linear-gradient(90deg, var(--ap-swim) 0 var(--s1), var(--ap-bike) var(--s1) var(--s2), var(--ap-run) var(--s2) 100%);
  filter: saturate(0.75) brightness(0.95);
}
.f-side {
  position: absolute;
  left: 0;
  top: 0;
  width: var(--t);
  height: var(--S);
  transform-origin: left;
  transform: rotateY(-90deg);
  background: linear-gradient(90deg, #b99d72, #a68859);
}
.sa-layer.on .f-front {
  filter: none;
}
.sa-legend {
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10.5px;
  color: var(--ap-mute);
}
.sa-sec {
  max-width: 1240px;
  margin: 0 auto;
  padding: 130px clamp(16px, 4vw, 48px) 0;
}
.sa-head {
  max-width: 620px;
}
.sa-body {
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.sa-split {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 50px;
  align-items: center;
}
.sa-split--r {
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
}
.sa-recs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-top: 30px;
}
.sa-fossil {
  box-shadow:
    inset 0 2px 8px rgba(90, 60, 20, 0.08),
    0 0 0 6px var(--sand-2);
}
.sa-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 26px 0 20px;
}
.sa-evs button {
  padding: 9px 16px;
  border-radius: 99px;
  border: 1px solid var(--sand-3);
  background: rgba(255, 255, 255, 0.5);
  font-size: 13px;
  color: var(--ap-mute);
  transition: all 0.25s;
}
.sa-evs button.on {
  background: var(--ap-ink);
  border-color: var(--ap-ink);
  color: var(--sand);
}
.sa-week {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 20px;
  align-items: start;
}
.sa-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 160px 16px 130px;
  text-align: center;
}
.sa-end h2 {
  margin-bottom: 24px;
}
.sa-end p {
  margin-top: 14px;
  font-size: 13px;
  color: var(--ap-mute);
}
.sa-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid var(--sand-3);
  font-size: 12px;
  color: var(--ap-mute);
}
.sa-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 960px) {
  .sa-hero,
  .sa-split,
  .sa-split--r,
  .sa-week {
    grid-template-columns: minmax(0, 1fr);
  }
  .sa-split--r > :first-child {
    order: 2;
  }
  .sa-recs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .sa-stage {
    height: 520px;
    order: -1;
  }
}
@media (max-width: 560px) {
  .sa-bar nav a:first-child {
    display: none;
  }
  .sa-stage {
    height: 600px;
    zoom: 0.62;
  }
  .sa-recs {
    grid-template-columns: minmax(0, 1fr);
  }
  .sa-sec {
    padding-top: 90px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .sa-iso,
  .sa-layer {
    animation: none;
  }
}
</style>
