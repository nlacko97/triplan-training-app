<script setup lang="ts">
/**
 * Feature page, version D: "Goals" (dark plum, by outcome). Starts from what
 * the athlete wants (finish a first tri, get faster, fit training around
 * life, stay healthy, understand sessions, train with friends, see progress,
 * keep data private). Picking a goal lays out the toolkit that serves it:
 * the first two features live, the rest as cards, in the order you'd meet
 * them. Then "Everything included": all features from the catalogue as one
 * checklist, grouped by area.
 */
import { APP_DARK } from '~/utils/landing-app'
import { AREAS, FEATURES, type Feature } from '~/utils/landing-features'

definePageMeta({ layout: false })
useHead({
  title: 'What do you want from training? · TriPlan',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Hanken+Grotesk:ital,wght@0,500;0,800;0,900;1,800&display=swap' },
  ],
})

const GOALS = [
  { key: 'first', label: 'Finish my first triathlon', icon: 'M4 20 10 8l4 6 2-3 4 9z', how: 'A season that builds to the day, tests for the numbers you don’t have yet, workouts on your wrist, and a race plan with the fuel worked out.', ids: ['season', 'tests', 'send', 'swim', 'raceplan', 'fuel'] },
  { key: 'faster', label: 'Get faster at my race', icon: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z', how: 'Weeks drafted from what you actually did, every rep checked against its target, records and run form to show what moved, and the race paced climb by climb.', ids: ['rolling', 'planactual', 'records', 'form', 'raceplan', 'splits'] },
  { key: 'busy', label: 'Fit training around a busy life', icon: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', how: 'Tell it what changed and the week redrafts. Sundays it drafts the next one. Missed sessions find a new home, and you can drag anything yourself.', ids: ['life', 'sunday', 'reflow', 'board', 'checkin', 'soften'] },
  { key: 'healthy', label: 'Stay healthy, not overcooked', icon: 'M12 21s-7-4.4-9.3-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.3 6c-2.3 4.6-9.3 9-9.3 9z', how: 'A morning check against your own normal, easier days when recovery sags, a coach that remembers your niggles, and rules that never stack hard days.', ids: ['ready', 'soften', 'baseline', 'notebook', 'rules', 'recload'] },
  { key: 'understand', label: 'Understand my sessions', icon: 'M3 12h4l3-8 4 16 3-8h4', how: 'Two lines after every session, every rep measured, plan against actual, zones and drift, a ghost of last time, and a coach you can ask why.', ids: ['debrief', 'reps', 'planactual', 'zones', 'ghost', 'chat'] },
  { key: 'friends', label: 'Train with my friends', icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm8 0a3 3 0 1 0 0-6M3 21c0-3.3 2.7-6 6-6s6 2.7 6 6m2-6c2.2 0 4 1.8 4 4', how: 'Their sessions in your timeline with reactions, a session together at each one’s pace, the squad’s week in one glance, and your body data never shared.', ids: ['timeline', 'trainwith', 'pulse', 'together', 'privacy', 'invites'] },
  { key: 'progress', label: 'See my progress', icon: 'M4 19V9m6 10V5m6 14v-7m4 7v-4', how: 'Fitness building over the season, records found in your files, streaks, durability, and a Wrapped story at the end of the year.', ids: ['fitness', 'records', 'streaks', 'durability', 'river', 'wrapped'] },
  { key: 'mine', label: 'Keep my data mine', icon: 'M6 10V8a6 6 0 0 1 12 0v2M5 10h14v11H5z', how: 'Bring your history from Garmin or intervals.icu, share only what you choose, use your own AI if you like, and take everything with you when you want.', ids: ['garmin', 'zip', 'privacy', 'mcp', 'export', 'notify'] },
] as const

const goal = ref<(typeof GOALS)[number]['key']>('busy')
const cur = computed(() => GOALS.find((g) => g.key === goal.value)!)
const kit = computed(() => cur.value.ids.map((id) => FEATURES.find((f) => f.id === id)).filter((f): f is Feature => !!f))
const live = computed(() => kit.value.filter((f) => f.demo).slice(0, 2))
const rest = computed(() => kit.value.filter((f) => !live.value.includes(f)))
const areaLabel = (k: string) => AREAS.find((a) => a.key === k)?.label ?? ''
const kitRef = ref<HTMLElement | null>(null)
function choose(k: (typeof GOALS)[number]['key']) {
  goal.value = k
  if (window.matchMedia('(max-width: 900px)').matches) nextTick(() => kitRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}
</script>

<template>
  <div class="gl" :style="APP_DARK">
    <header class="gl-bar">
      <NuxtLink to="/welcome" class="gl-logo"><i />TriPlan</NuxtLink>
      <nav>
        <a href="#all">Everything included</a>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="gl-btn gl-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="gl-hero">
      <p class="gl-k">Features, by what you want</p>
      <h1>What do you want<br /><em>from training?</em></h1>
      <p class="gl-lede">Pick one. We’ll show you exactly which parts of TriPlan get you there, in the order you’d use them.</p>
      <div class="gl-goals" role="tablist" aria-label="Goals">
        <button v-for="g in GOALS" :key="g.key" role="tab" :aria-selected="goal === g.key" :class="{ on: goal === g.key }" @click="choose(g.key)">
          <svg viewBox="0 0 24 24"><path :d="g.icon" /></svg>
          {{ g.label }}
        </button>
      </div>
    </section>

    <section ref="kitRef" class="gl-kit" role="tabpanel">
      <Transition name="gl-sw" mode="out-in">
        <div :key="goal">
          <div class="gl-kit-h">
            <p class="gl-k">Your toolkit · {{ kit.length }} features</p>
            <h2>{{ cur.label }}.</h2>
            <p>{{ cur.how }}</p>
          </div>
          <div v-if="live.length" class="gl-live">
            <article v-for="(f, i) in live" :key="f.id" class="gl-lc">
              <header><span>{{ String(i + 1).padStart(2, '0') }}</span><div><b>{{ f.title }}</b><small>{{ f.get }}</small></div></header>
              <LandingFeatureDemo :demo="f.demo!" compact />
            </article>
          </div>
          <ol class="gl-rest" :style="{ counterReset: `k ${live.length}` }">
            <li v-for="f in rest" :key="f.id">
              <small>{{ areaLabel(f.area) }}</small>
              <b>{{ f.title }}</b>
              <p class="g">{{ f.get }}</p>
              <p>{{ f.what }}</p>
              <span class="w">{{ f.where }}</span>
            </li>
          </ol>
        </div>
      </Transition>
    </section>

    <section id="all" class="gl-all">
      <div class="gl-plan">
        <div class="gl-plan-h">
          <p class="gl-k">Everything included</p>
          <h2>One plan. <em>All {{ FEATURES.length }} features.</em></h2>
          <div class="gl-price"><b>Free</b><span>during the beta</span></div>
          <NuxtLink to="/register" class="gl-btn">Request access</NuxtLink>
          <small>Needs a Garmin or an intervals.icu account. Some features need HRV, power or GPS data; each one says so.</small>
        </div>
        <div class="gl-cols">
          <div v-for="a in AREAS" :key="a.key" class="gl-col">
            <b>{{ a.label }}</b>
            <ul>
              <li v-for="f in FEATURES.filter((x) => x.area === a.key)" :key="f.id" :title="f.what">
                <svg viewBox="0 0 24 24"><path d="M5 12.5 10 17l9-10" /></svg>{{ f.title }}
              </li>
            </ul>
          </div>
        </div>
      </div>
      <p class="gl-more">Want the details? <NuxtLink to="/welcome/features-index">Search every feature →</NuxtLink></p>
    </section>

    <footer class="gl-foot">
      <span>TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.gl {
  --disp: 'Hanken Grotesk', 'Sora', sans-serif;
  --hi: #ffb38a;
  --plum: #140e16;
  min-height: 100vh;
  background:
    radial-gradient(70% 40% at 80% 0%, rgba(255, 179, 138, 0.12), transparent 70%),
    var(--plum);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.gl-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px clamp(16px, 3vw, 40px);
}
.gl-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--disp);
  font-weight: 900;
  font-size: 22px;
}
.gl-logo i {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: conic-gradient(var(--ap-swim) 0 33%, var(--ap-bike) 0 66%, var(--ap-run) 0);
}
.gl-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.gl-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--hi);
  color: #2a1408;
  font-weight: 700;
  font-size: 15px;
}
.gl-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.gl-k {
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 900;
  letter-spacing: -0.035em;
  line-height: 0.98;
}
h1 em,
h2 em {
  font-style: italic;
  font-weight: 800;
  color: var(--hi);
}
.gl-hero {
  max-width: 1200px;
  margin: 0 auto;
  padding: 60px clamp(16px, 3vw, 40px) 30px;
}
h1 {
  margin: 16px 0 18px;
  font-size: clamp(46px, 7vw, 104px);
}
.gl-lede {
  max-width: 560px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.gl-goals {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin-top: 34px;
}
.gl-goals button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 18px;
  min-height: 120px;
  padding: 18px;
  border-radius: 20px;
  border: 1px solid #2c2230;
  background: #1b141e;
  text-align: left;
  font-family: var(--disp);
  font-weight: 800;
  font-size: 18px;
  line-height: 1.15;
  color: var(--ap-ink2);
  transition:
    background 0.25s,
    border-color 0.25s,
    transform 0.25s,
    color 0.25s;
}
.gl-goals button:hover {
  transform: translateY(-2px);
  border-color: #4a3a50;
}
.gl-goals svg {
  width: 26px;
  height: 26px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.gl-goals button.on {
  background: var(--hi);
  border-color: var(--hi);
  color: #2a1408;
}

.gl-kit {
  max-width: 1200px;
  margin: 0 auto;
  padding: 50px clamp(16px, 3vw, 40px) 0;
  scroll-margin-top: 10px;
}
.gl-kit-h {
  max-width: 760px;
}
.gl-kit-h h2 {
  margin: 12px 0 14px;
  font-size: clamp(36px, 4.6vw, 64px);
}
.gl-kit-h p:last-child {
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.gl-live {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-top: 30px;
  align-items: start;
}
.gl-lc header {
  display: flex;
  gap: 14px;
  margin-bottom: 14px;
}
.gl-lc header span,
.gl-rest li::before {
  font-family: var(--disp);
  font-weight: 900;
  font-size: 26px;
  line-height: 1;
  color: var(--hi);
}
.gl-lc header b {
  display: block;
  font-family: var(--disp);
  font-weight: 800;
  font-size: 20px;
}
.gl-lc header small {
  font-size: 13px;
  color: var(--ap-ink2);
}
.gl-rest {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
}
.gl-rest li {
  counter-increment: k;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 18px;
  border-radius: 18px;
  border: 1px solid #2c2230;
  background: #1b141e;
}
.gl-rest li::before {
  content: counter(k, decimal-leading-zero);
  margin-bottom: 8px;
}
.gl-rest small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.gl-rest b {
  font-family: var(--disp);
  font-weight: 800;
  font-size: 17px;
}
.gl-rest p {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--ap-mute);
}
.gl-rest p.g {
  color: var(--ap-ink);
}
.gl-rest .w {
  margin-top: auto;
  padding-top: 8px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--hi);
}
.gl-sw-enter-active,
.gl-sw-leave-active {
  transition:
    opacity 0.25s,
    transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.gl-sw-enter-from {
  opacity: 0;
  transform: translateY(14px);
}
.gl-sw-leave-to {
  opacity: 0;
}

.gl-all {
  max-width: 1200px;
  margin: 0 auto;
  padding: 120px clamp(16px, 3vw, 40px) 100px;
}
.gl-plan {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  gap: 40px;
  padding: clamp(22px, 3vw, 40px);
  border-radius: 28px;
  border: 1px solid #3a2c3e;
  background: linear-gradient(160deg, #22182a, #170f19 60%);
  box-shadow: 0 40px 100px -50px rgba(255, 179, 138, 0.35);
}
.gl-plan-h h2 {
  margin: 12px 0 22px;
  font-size: clamp(32px, 3.4vw, 46px);
}
.gl-price {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 20px;
}
.gl-price b {
  font-family: var(--disp);
  font-weight: 900;
  font-size: 56px;
  line-height: 1;
}
.gl-price span {
  color: var(--ap-mute);
}
.gl-plan-h small {
  display: block;
  margin-top: 18px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ap-mute);
}
.gl-cols {
  columns: 3 200px;
  column-gap: 28px;
}
.gl-col {
  break-inside: avoid;
  margin-bottom: 22px;
}
.gl-col > b {
  display: block;
  margin-bottom: 6px;
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--hi);
}
.gl-col ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.gl-col li {
  display: flex;
  gap: 8px;
  padding: 4px 0;
  font-size: 13px;
  line-height: 1.4;
  color: var(--ap-ink2);
}
.gl-col svg {
  flex: none;
  width: 14px;
  height: 14px;
  margin-top: 2px;
  fill: none;
  stroke: var(--ap-pos);
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.gl-more {
  margin-top: 24px;
  text-align: center;
  font-size: 14px;
  color: var(--ap-mute);
}
.gl-more a {
  color: var(--hi);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.gl-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 3vw, 40px);
  border-top: 1px solid #2c2230;
  font-size: 12px;
  color: var(--ap-mute);
}
.gl-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 1000px) {
  .gl-goals {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .gl-live,
  .gl-plan {
    grid-template-columns: minmax(0, 1fr);
  }
  .gl-rest {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 560px) {
  .gl-bar nav a:not(.gl-btn) {
    display: none;
  }
  .gl-goals button {
    min-height: 0;
    gap: 10px;
    padding: 14px;
    font-size: 15px;
  }
  .gl-rest {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
