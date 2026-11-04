<script setup lang="ts">
/**
 * Landing design "Fettle" (light, editorial, generalist). About memory: the
 * coach keeps a notebook of what you tell it, and that notebook shapes the
 * plan. Index cards from the real notebook fan out in the hero; a sentence
 * becomes a note, the note changes a session; the debrief feeds it too.
 */
import { APP_LIGHT, NEW_NOTE, NOTES, RECORDS } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Fettle · A coach that remembers',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Libre+Caslon+Display&family=Libre+Caslon+Text:ital@0;1&display=swap' },
  ],
})

/* hero: the notebook as a fanned deck; click to bring a card forward */
const front = ref(0)
const FAN = [
  { r: -9, x: -40, y: 16 },
  { r: -2, x: 0, y: 0 },
  { r: 6, x: 44, y: 14 },
  { r: 13, x: 86, y: 40 },
]
function cardStyle(i: number) {
  const k = (i - front.value + NOTES.length) % NOTES.length
  const f = FAN[k]!
  return { transform: `translate(${f.x}px, ${f.y}px) rotate(${f.r}deg)`, zIndex: 10 - k }
}
let cycle: ReturnType<typeof setInterval> | undefined

/* the memory loop: sentence → note → plan change */
const stage = ref(0)
let loop: ReturnType<typeof setTimeout>[] = []
function play() {
  loop.forEach(clearTimeout)
  stage.value = 0
  loop = [setTimeout(() => (stage.value = 1), 900), setTimeout(() => (stage.value = 2), 5200), setTimeout(() => (stage.value = 3), 6600)]
}

onMounted(() => {
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) cycle = setInterval(() => (front.value = (front.value + 1) % NOTES.length), 3200)
})
onBeforeUnmount(() => {
  clearInterval(cycle)
  loop.forEach(clearTimeout)
})
</script>

<template>
  <div class="ft" :style="APP_LIGHT">
    <header class="ft-bar">
      <NuxtLink to="/welcome" class="ft-logo">Fettle</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="ft-btn ft-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="ft-hero">
      <div class="ft-copy">
        <p class="ft-k">No. 1 · On memory</p>
        <h1>A coach that<br /><em>remembers.</em></h1>
        <p class="ft-lede">The knee that grumbles on the track. The club ride that’s never really easy. The ski week in January. Tell it once and it keeps a notebook, so every plan it writes already knows you.</p>
        <div class="ft-cta">
          <NuxtLink to="/register" class="ft-btn">Request access</NuxtLink>
          <span>For runners, riders and triathletes</span>
        </div>
      </div>
      <div class="ft-deck" aria-label="Notes from the coach's notebook">
        <article v-for="(n, i) in NOTES" :key="n.title" class="ft-card" :style="cardStyle(i)" @click="front = i">
          <p class="cat">{{ n.cat }}</p>
          <h4>{{ n.title }}</h4>
          <p class="since">since {{ n.since }}</p>
          <p class="body">{{ n.body }}</p>
          <p class="act"><span>Edit</span><span>Archive</span></p>
        </article>
      </div>
    </section>

    <div class="ft-rule"><span>✦</span></div>

    <section class="ft-sec">
      <LandingReveal class="ft-head">
        <p class="ft-k">I · Say it once</p>
        <h2>One sentence in.<br /><em>A better week out.</em></h2>
      </LandingReveal>
      <LandingReveal :fx="false" class="ft-loop" @shown="play">
        <div class="ft-step" :class="{ on: stage >= 0 }">
          <small>You, in the coach chat</small>
          <p class="ft-said">“{{ NEW_NOTE.said }}”</p>
        </div>
        <div class="ft-arrow" :class="{ on: stage >= 1 }" aria-hidden="true">→</div>
        <div class="ft-step" :class="{ on: stage >= 1 }">
          <small>The coach writes it down</small>
          <LandingAppNotebook :writing="stage >= 1" :count="1" />
        </div>
        <div class="ft-arrow" :class="{ on: stage >= 2 }" aria-hidden="true">→</div>
        <div class="ft-step" :class="{ on: stage >= 2 }">
          <small>Next week’s draft uses it</small>
          <div class="ft-sess">
            <p class="m"><b>Run</b> Saturday · 55m <span>● key</span></p>
            <h4>Track 6 × 800</h4>
            <p class="why" :class="{ on: stage >= 3 }">Back on the track: the knee was clear. Friday stays quiet, as your note says.</p>
          </div>
        </div>
        <button class="ft-replay" @click="play">Play again</button>
      </LandingReveal>
    </section>

    <section class="ft-sec ft-split">
      <LandingReveal class="ft-head">
        <p class="ft-k">II · Yours to read</p>
        <h2>Nothing hidden<br /><em>in the margins.</em></h2>
        <p class="ft-body">Every note the coach keeps is on one page in Settings: what my coach knows. Correct it, archive what’s no longer true. The coach reads the notebook before every answer, and nothing else about you leaves it.</p>
      </LandingReveal>
      <LandingReveal><LandingAppNotebook :count="3" /></LandingReveal>
    </section>

    <section class="ft-sec ft-split ft-split--r">
      <LandingReveal v-slot="{ shown }"><LandingAppDebrief :autoplay="shown" /></LandingReveal>
      <LandingReveal class="ft-head">
        <p class="ft-k">III · After every session</p>
        <h2>How did<br /><em>it feel?</em></h2>
        <p class="ft-body">One number, one line, and a box to tick if it’s worth remembering. The coach puts your words next to the heart rate and the watts, and tells you what it makes of both.</p>
      </LandingReveal>
    </section>

    <section class="ft-sec">
      <LandingReveal class="ft-head">
        <p class="ft-k">IV · The good days too</p>
        <h2>It remembers<br /><em>your best.</em></h2>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="ft-recs">
        <LandingAppRecord v-for="r in RECORDS" :key="r.label" :rec="r" :show="shown" />
      </LandingReveal>
    </section>

    <section class="ft-end">
      <h2>Get in<br /><em>fine fettle.</em></h2>
      <NuxtLink to="/register" class="ft-btn">Request access</NuxtLink>
      <p>Garmin or intervals.icu · free during the beta</p>
    </section>

    <footer class="ft-foot">
      <span>Fettle · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.ft {
  --disp: 'Libre Caslon Display', Georgia, serif;
  --text: 'Libre Caslon Text', Georgia, serif;
  --red: #b3261e;
  min-height: 100vh;
  background: #f4efe6;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.ft-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 24px clamp(16px, 4vw, 56px);
  border-bottom: 1px solid #d9d0bf;
}
.ft-logo {
  font-family: var(--disp);
  font-size: 30px;
}
.ft-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.ft-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: #f4efe6;
  font-weight: 600;
  font-size: 15px;
  transition: background 0.25s;
}
.ft-btn:hover {
  background: var(--red);
}
.ft-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.ft-k {
  font-family: var(--text);
  font-style: italic;
  font-size: 15px;
  color: var(--red);
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 400;
  letter-spacing: -0.015em;
  line-height: 0.98;
}
h1 em,
h2 em {
  color: var(--red);
}
h1 {
  margin: 14px 0 24px;
  font-size: clamp(56px, 8vw, 128px);
}
h2 {
  margin: 10px 0 20px;
  font-size: clamp(42px, 5.4vw, 84px);
}
.ft-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  gap: 40px;
  align-items: center;
  max-width: 1320px;
  margin: 0 auto;
  padding: 70px clamp(16px, 4vw, 56px) 90px;
}
.ft-lede {
  max-width: 560px;
  font-family: var(--text);
  font-size: 19px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.ft-cta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
  margin-top: 28px;
}
.ft-cta span {
  font-family: var(--text);
  font-style: italic;
  font-size: 14px;
  color: var(--ap-mute);
}
.ft-deck {
  position: relative;
  height: 380px;
  max-width: 420px;
  width: 100%;
  justify-self: center;
}
.ft-card {
  position: absolute;
  inset: 0 50px 60px 0;
  padding: 22px 24px;
  border-radius: 16px;
  background: #fffdf8;
  border: 1px solid #e3d9c7;
  box-shadow: 0 18px 40px -22px rgba(60, 40, 20, 0.45);
  cursor: pointer;
  transition: transform 0.9s cubic-bezier(0.2, 0.8, 0.2, 1);
  text-align: left;
  background-image: repeating-linear-gradient(transparent 0 27px, rgba(179, 38, 30, 0.07) 27px 28px);
  background-position: 0 70px;
}
.ft-card .cat,
.ft-card .since,
.ft-card .act {
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ft-card h4 {
  margin: 8px 0 2px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 20px;
  line-height: 1.15;
}
.ft-card .body {
  margin: 14px 0;
  font-size: 14px;
  line-height: 2;
  color: var(--ap-ink2);
}
.ft-card .act {
  position: absolute;
  right: 22px;
  bottom: 18px;
  display: flex;
  gap: 16px;
}
.ft-rule {
  display: flex;
  align-items: center;
  gap: 16px;
  max-width: 1200px;
  margin: 0 auto;
  padding: 0 clamp(16px, 4vw, 56px);
  color: var(--red);
}
.ft-rule::before,
.ft-rule::after {
  content: '';
  flex: 1;
  height: 1px;
  background: #d9d0bf;
}
.ft-sec {
  max-width: 1240px;
  margin: 0 auto;
  padding: 110px clamp(16px, 4vw, 56px) 0;
}
.ft-head {
  max-width: 640px;
}
.ft-body {
  font-family: var(--text);
  font-size: 17px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.ft-loop {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 40px minmax(0, 1.2fr) 40px minmax(0, 1fr);
  gap: 14px;
  align-items: start;
  margin-top: 36px;
}
.ft-step {
  opacity: 0.2;
  transform: translateY(10px);
  transition:
    opacity 0.6s,
    transform 0.6s;
}
.ft-step.on {
  opacity: 1;
  transform: none;
}
.ft-step small {
  display: block;
  margin-bottom: 10px;
  font-family: var(--text);
  font-style: italic;
  font-size: 14px;
  color: var(--ap-mute);
}
.ft-said {
  margin: 0;
  padding: 16px 18px;
  border-radius: 18px 18px 6px 18px;
  background: var(--ap-ink);
  color: #f4efe6;
  font-size: 15px;
  line-height: 1.5;
}
.ft-arrow {
  align-self: center;
  margin-top: 30px;
  font-family: var(--disp);
  font-size: 34px;
  color: var(--red);
  opacity: 0;
  transition: opacity 0.5s;
}
.ft-arrow.on {
  opacity: 1;
}
.ft-sess {
  padding: 16px 18px;
  border-radius: 16px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  border-left: 3px solid var(--ap-run);
}
.ft-sess .m {
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ft-sess .m b {
  color: var(--ap-run);
}
.ft-sess .m span {
  color: var(--ap-ink);
}
.ft-sess h4 {
  margin: 6px 0 8px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 19px;
}
.why {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--red) 8%, transparent);
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ap-ink2);
  opacity: 0;
  transition: opacity 0.6s;
}
.why.on {
  opacity: 1;
}
.ft-replay {
  position: absolute;
  right: 0;
  bottom: -40px;
  font-family: var(--text);
  font-style: italic;
  font-size: 14px;
  color: var(--ap-mute);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.ft-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 50px;
  align-items: center;
}
.ft-recs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-top: 30px;
}
.ft-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 160px 16px 130px;
  text-align: center;
}
.ft-end h2 {
  margin-bottom: 24px;
}
.ft-end p {
  margin-top: 14px;
  font-family: var(--text);
  font-style: italic;
  font-size: 14px;
  color: var(--ap-mute);
}
.ft-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 56px);
  border-top: 1px solid #d9d0bf;
  font-size: 12px;
  color: var(--ap-mute);
}
.ft-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 960px) {
  .ft-hero,
  .ft-split {
    grid-template-columns: minmax(0, 1fr);
  }
  .ft-split--r > :first-child {
    order: 2;
  }
  .ft-loop {
    grid-template-columns: minmax(0, 1fr);
  }
  .ft-arrow {
    margin: 0;
    justify-self: center;
    transform: rotate(90deg);
  }
  .ft-recs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 560px) {
  .ft-bar nav a:first-child {
    display: none;
  }
  .ft-deck {
    height: 380px;
    max-width: 290px;
    transform: scale(0.9);
    transform-origin: 30% 30%;
  }
  .ft-card {
    inset: 0 30px 50px 0;
  }
  .ft-recs {
    grid-template-columns: minmax(0, 1fr);
  }
  .ft-sec {
    padding-top: 90px;
  }
}
</style>
