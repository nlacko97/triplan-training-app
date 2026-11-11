<script setup lang="ts">
/**
 * Feature page, version A: "Everything you get" (dark catalogue). A sticky
 * category rail and ten pillars, each with the outcome in one line, the
 * concrete capabilities as a checklist, and the live app components that
 * show it. Then a comparison with a watch app and a human coach, what you
 * need to start, and an FAQ.
 */
import { DEMO_EVENTS, type DemoEvent } from '~/utils/landing-demo'
import { APP_DARK, RECORDS } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Features · What you get with TriPlan',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&display=swap' },
  ],
})

type Pillar = { id: string; nav: string; k: string; h: string; out: string; list: string[] }
const PILLARS: Pillar[] = [
  {
    id: 'plan', nav: 'Your plan', k: 'Planning', h: 'A season plan built around your race',
    out: 'You always know what today is for, and how it gets you to race day.',
    list: ['Season outline to your A-race: base, build, peak, taper, with deload weeks', 'Each week drafted from the one you actually did, not a fixed PDF', 'Hard days never back to back, weekly load capped', 'Built for triathlon, at home with runners and cyclists'],
  },
  {
    id: 'week', nav: 'The week bends', k: 'Re-planning', h: 'A week that moves when life does',
    out: 'Travel, a bad night or a crazy Thursday no longer wreck the plan.',
    list: ['Tell the coach what changed; it redrafts the week by the same rules', 'Every change shows as a diff you accept or ignore', 'Sunday evening: last week reviewed, next week drafted, with a line on why', 'Move sessions yourself on the week board; it warns before you stack hard days'],
  },
  {
    id: 'coach', nav: 'Coach chat', k: 'AI coach', h: 'A coach you can talk to, who knows your data',
    out: 'Real answers about your training, in your numbers, any time.',
    list: ['Reads your sessions, recovery and plan through tools, not guesses', 'Plan changes arrive as cards: Apply, then Undo if you change your mind', 'Keeps a notebook on you (injuries, tests, preferences) that you can edit', 'Prefer Claude or ChatGPT? Connect it over MCP with the same tools'],
  },
  {
    id: 'ready', nav: 'Readiness', k: 'Recovery', h: 'A morning check against your own normal',
    out: 'Go hard when you are ready, ease off before you dig a hole.',
    list: ['HRV against your 60-day baseline, not a population average', 'Sleep, resting heart rate, Body Battery and form side by side', 'A rough night softens today, with your OK', 'Notices when the numbers sag for days, and says so'],
  },
  {
    id: 'session', nav: 'Session analysis', k: 'Analysis', h: 'Every session read back to you',
    out: 'You know whether the session did its job, not just that it happened.',
    list: ['Reps found automatically and checked against the plan', 'Power, pace and heart rate per rep; time in zone; heart-rate drift', 'Swim sets split per 100 m; auto-laps never mistaken for structure', 'A short debrief after every sync, plus your “how did it feel?”'],
  },
  {
    id: 'watch', nav: 'On your watch', k: 'Workouts', h: 'Structured workouts, straight to your watch',
    out: 'No more memorising intervals or guessing targets mid-session.',
    list: ['Write workouts in plain text; see the structure as you type', 'Targets in pace, watts or heart rate, at your own thresholds', 'Send to Garmin in one tap', 'Change a session after sending it and the app flags the watch copy as out of date'],
  },
  {
    id: 'progress', nav: 'Progress', k: 'Progress', h: 'Proof that it’s working',
    out: 'See fitness build and records fall, and know what to fix next.',
    list: ['Fitness, fatigue and form over the whole season', 'Records found in your files: power, run and swim bests', 'Run form judged at your usual pace: cadence, bounce, contact, balance', 'Swim efficiency and late-run fade over time'],
  },
  {
    id: 'friends', nav: 'Friends', k: 'Social', h: 'Train together, without oversharing',
    out: 'Reactions and company from the people you train with. Your health data stays yours.',
    list: ['Friends’ sessions in a timeline, with five reactions: Nod, Fire, Quick, Grit, Flow', 'You choose per friend: sessions, or sessions with load', 'Never shared: heart rate, HRV, sleep, maps, plan, notes', '“Train with…”: one session, each of you at your own paces'],
  },
  {
    id: 'wrapped', nav: 'Season Wrapped', k: 'Your year', h: 'Your season, wrapped',
    out: 'A story of your year worth sharing, built from your own numbers.',
    list: ['Hours, longest week, records, consistency', 'Swipeable story, saved as images', 'Share by link, with only the sections you pick', 'Never includes health data or notes'],
  },
  {
    id: 'data', nav: 'Your data', k: 'Connections', h: 'Works with what you already use',
    out: 'Start with years of history on day one, and leave with all of it.',
    list: ['Garmin direct: activities, sleep, HRV, Body Battery', 'intervals.icu: history, zones and fitness as they are', 'Garmin export zip: backfill years at once', 'Export or delete everything, any time'],
  },
]

const COMPARE: { row: string; watch: string; tp: string; coach: string }[] = [
  { row: 'A plan to your race', watch: 'Generic or none', tp: 'Yours, drafted weekly', coach: 'Yes' },
  { row: 'Re-plans when life happens', watch: 'No', tp: 'In seconds, by the rules', coach: 'When they reply' },
  { row: 'Reads every session', watch: 'Shows charts', tp: 'Rep by rep, with a debrief', coach: 'Some, if you ask' },
  { row: 'Recovery shapes today', watch: 'A score', tp: 'Changes the session, with your OK', coach: 'If you tell them' },
  { row: 'Answers at 6 a.m.', watch: 'No', tp: 'Yes', coach: 'Rarely' },
  { row: 'Cost', watch: 'Included', tp: 'Free in beta', coach: '€100–300 a month' },
]

const FAQ = [
  ['Do I need a Garmin?', 'A Garmin or an intervals.icu account. intervals.icu works with most watches and bike computers, so Coros, Wahoo and others get in that way.'],
  ['Is it only for triathletes?', 'No. It started there, but runners and cyclists get the same planning, analysis and coach.'],
  ['Will it change my plan without asking?', 'Never. Every change, from the coach or the Sunday draft, waits for you to accept it, and can be undone.'],
  ['Who sees my data?', 'You. Friends see only the session facts you choose, never health data. You can export or delete everything.'],
]

const event = ref<DemoEvent['key']>('travel')
const accepted = ref(false)
watch(event, () => (accepted.value = false))

/* active category for the rail */
const active = ref('plan')
const secs = ref<HTMLElement[]>([])
let io: IntersectionObserver | undefined
onMounted(() => {
  io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (active.value = (e.target as HTMLElement).id)), { rootMargin: '-35% 0px -60% 0px' })
  secs.value.forEach((el) => io!.observe(el))
})
onBeforeUnmount(() => io?.disconnect())
</script>

<template>
  <div class="ft" :style="APP_DARK">
    <header class="ft-bar">
      <NuxtLink to="/welcome" class="ft-logo"><i />TriPlan</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="ft-btn ft-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="ft-hero">
      <p class="ft-k">Features</p>
      <h1>Everything a coach does.<br /><span>Most of what a coach can’t.</span></h1>
      <p class="ft-lede">Ten things you get the day you connect your watch. Each one is shown below as it looks in the app.</p>
      <div class="ft-chips">
        <a v-for="(p, i) in PILLARS" :key="p.id" :href="`#${p.id}`"><i>{{ String(i + 1).padStart(2, '0') }}</i>{{ p.nav }}</a>
      </div>
    </section>

    <div class="ft-body">
      <nav class="ft-rail" aria-label="Features">
        <a v-for="p in PILLARS" :key="p.id" :href="`#${p.id}`" :class="{ on: active === p.id }">{{ p.nav }}</a>
      </nav>

      <div class="ft-list">
        <section v-for="(p, i) in PILLARS" :id="p.id" :key="p.id" ref="secs" class="ft-p">
          <LandingReveal class="ft-p-copy">
            <p class="ft-k"><b>{{ String(i + 1).padStart(2, '0') }}</b>{{ p.k }}</p>
            <h2>{{ p.h }}</h2>
            <p class="ft-out"><i>You get</i>{{ p.out }}</p>
            <ul>
              <li v-for="l in p.list" :key="l"><svg viewBox="0 0 24 24"><path d="M5 12.5 10 17l9-10" /></svg>{{ l }}</li>
            </ul>
          </LandingReveal>
          <LandingReveal v-slot="{ shown }" class="ft-p-demo" :class="p.id">
            <template v-if="p.id === 'plan'">
              <LandingAppRace :show="shown" />
              <LandingAppWeek event="planned" :rows-below="560" />
            </template>
            <template v-else-if="p.id === 'week'">
              <div class="ft-evs">
                <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
              </div>
              <LandingAppWeek :event="event" :ghosts="!accepted" :rows-below="560" />
              <LandingAppSunday :play="shown" />
            </template>
            <template v-else-if="p.id === 'coach'">
              <LandingAppProposal />
              <LandingAppNotebook :writing="shown" :count="1" />
            </template>
            <template v-else-if="p.id === 'ready'">
              <div class="ft-row">
                <div class="ft-ring"><LandingAppRing :strained="shown" :size="170" /></div>
                <LandingAppSleep :show="shown" />
              </div>
              <LandingAppHrv :show="shown" />
            </template>
            <template v-else-if="p.id === 'session'">
              <LandingAppTelemetry />
              <div class="ft-row">
                <LandingAppZones :show="shown" />
                <LandingAppDebrief />
              </div>
            </template>
            <template v-else-if="p.id === 'watch'">
              <LandingAppBuilder :play="shown" />
              <div class="ft-watch"><LandingAppWatch :size="220" :speed="50" /></div>
            </template>
            <template v-else-if="p.id === 'progress'">
              <LandingAppFitness :show="shown" />
              <div class="ft-recs"><LandingAppRecord v-for="r in RECORDS.slice(0, 3)" :key="r.label" :rec="r" :show="shown" /></div>
              <LandingAppForm :show="shown" />
            </template>
            <template v-else-if="p.id === 'friends'">
              <div class="ft-row">
                <LandingAppFriends :count="2" />
                <LandingAppShared :resolved="shown" />
              </div>
            </template>
            <template v-else-if="p.id === 'wrapped'">
              <div class="ft-wr"><LandingAppWrapped :width="250" /><LandingAppWrapped :width="250" :interval="3400" class="ft-wr-b" /></div>
            </template>
            <template v-else>
              <div class="ft-src">
                <div v-for="s in [['Garmin', 'Direct sync', 'var(--ap-swim)'], ['intervals.icu', 'History, zones, fitness', 'var(--ap-bike)'], ['Garmin export', 'Years of history from one zip', 'var(--ap-warn)'], ['Your export', 'Everything, any time', 'var(--ap-run)']]" :key="s[0]" class="ft-src-c" :style="{ '--sc': s[2] }">
                  <b>{{ s[0] }}</b><span>{{ s[1] }}</span>
                </div>
              </div>
            </template>
          </LandingReveal>
        </section>
      </div>
    </div>

    <section class="ft-sec">
      <LandingReveal class="ft-sh">
        <p class="ft-k">How it compares</p>
        <h2>Between your watch app and a coach.</h2>
      </LandingReveal>
      <LandingReveal class="ft-table" role="table">
        <div class="tr th" role="row"><span role="columnheader" /><span role="columnheader">Watch app</span><span role="columnheader" class="us">TriPlan</span><span role="columnheader">Human coach</span></div>
        <div v-for="c in COMPARE" :key="c.row" class="tr" role="row">
          <span role="rowheader">{{ c.row }}</span><span role="cell">{{ c.watch }}</span><span role="cell" class="us">{{ c.tp }}</span><span role="cell">{{ c.coach }}</span>
        </div>
      </LandingReveal>
    </section>

    <section class="ft-sec ft-faq">
      <LandingReveal class="ft-sh">
        <p class="ft-k">Before you start</p>
        <h2>Questions people ask.</h2>
      </LandingReveal>
      <div class="ft-faq-g">
        <details v-for="(q, i) in FAQ" :key="q[0]" :open="i === 0">
          <summary>{{ q[0] }}</summary>
          <p>{{ q[1] }}</p>
        </details>
      </div>
    </section>

    <section class="ft-end">
      <h2>Connect your watch. <span>Get all ten.</span></h2>
      <NuxtLink to="/register" class="ft-btn">Request access</NuxtLink>
      <small>Free during the beta</small>
    </section>

    <footer class="ft-foot">
      <span>TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.ft {
  --disp: 'Bricolage Grotesque', 'Sora', sans-serif;
  --hi: #ff6a4d;
  min-height: 100vh;
  background: #0c0b0a;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.ft-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px clamp(16px, 3vw, 40px);
}
.ft-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--disp);
  font-weight: 800;
  font-size: 22px;
  letter-spacing: -0.03em;
}
.ft-logo i {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: conic-gradient(var(--ap-swim) 0 33%, var(--ap-bike) 0 66%, var(--ap-run) 0);
}
.ft-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.ft-btn {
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
.ft-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 40px -10px var(--hi);
}
.ft-btn--sm {
  padding: 8px 14px;
  border-radius: 10px;
  font-size: 13px;
}
.ft-k {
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
.ft-k b {
  font-family: var(--disp);
  font-size: 20px;
  letter-spacing: 0;
  color: var(--hi);
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 800;
  letter-spacing: -0.035em;
  line-height: 1;
}
h1 span,
h2 span {
  color: var(--hi);
}
.ft-hero {
  max-width: 1100px;
  margin: 0 auto;
  padding: 80px clamp(16px, 3vw, 40px) 40px;
  text-align: center;
}
.ft-hero .ft-k {
  justify-content: center;
}
h1 {
  margin: 18px 0 20px;
  font-size: clamp(42px, 6vw, 88px);
}
.ft-lede {
  max-width: 560px;
  margin: 0 auto;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.ft-chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 36px;
}
.ft-chips a {
  display: inline-flex;
  gap: 8px;
  padding: 9px 14px;
  border-radius: 12px;
  border: 1px solid #2a2824;
  background: #151412;
  font-size: 14px;
  color: var(--ap-ink2);
  transition:
    border-color 0.2s,
    color 0.2s;
}
.ft-chips a:hover {
  border-color: var(--hi);
  color: var(--ap-ink);
}
.ft-chips i {
  font-style: normal;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--hi);
}

.ft-body {
  display: grid;
  grid-template-columns: 190px minmax(0, 1fr);
  gap: 40px;
  max-width: 1360px;
  margin: 0 auto;
  padding: 40px clamp(16px, 3vw, 40px) 0;
}
.ft-rail {
  position: sticky;
  top: 30px;
  align-self: start;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-left: 12px;
  border-left: 1px solid #262420;
}
.ft-rail a {
  position: relative;
  padding: 7px 10px;
  border-radius: 8px;
  font-size: 13px;
  color: var(--ap-mute);
  transition: color 0.25s;
}
.ft-rail a.on {
  color: var(--ap-ink);
}
.ft-rail a.on::before {
  content: '';
  position: absolute;
  left: -14px;
  top: 6px;
  bottom: 6px;
  width: 3px;
  border-radius: 2px;
  background: var(--hi);
}
.ft-p {
  display: grid;
  grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
  gap: 40px;
  align-items: start;
  padding: 70px 0;
  border-top: 1px solid #1f1d1a;
  scroll-margin-top: 20px;
}
.ft-p:first-child {
  border-top: 0;
  padding-top: 20px;
}
.ft-p-copy {
  position: sticky;
  top: 30px;
}
.ft-p h2 {
  margin: 14px 0 16px;
  font-size: clamp(30px, 3.2vw, 46px);
}
.ft-out {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0 0 20px;
  padding: 14px 16px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--hi) 10%, #151412);
  border: 1px solid color-mix(in srgb, var(--hi) 25%, #262420);
  font-size: 15px;
  line-height: 1.5;
}
.ft-out i {
  font-style: normal;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--hi);
}
.ft-p ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.ft-p li {
  display: flex;
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid #1f1d1a;
  font-size: 14px;
  line-height: 1.5;
  color: var(--ap-ink2);
}
.ft-p li svg {
  flex: none;
  width: 16px;
  height: 16px;
  margin-top: 2px;
  fill: none;
  stroke: var(--ap-pos);
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.ft-p-demo {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.ft-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
.ft-p-demo.ready .ft-row {
  grid-template-columns: auto minmax(0, 1fr);
}
.ft-ring,
.ft-watch {
  display: grid;
  place-items: center;
  padding: 18px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.ft-watch {
  padding: 30px;
  background: radial-gradient(60% 60% at 50% 50%, color-mix(in srgb, var(--ap-run) 14%, var(--ap-card)), var(--ap-card));
}
.ft-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ft-evs button {
  padding: 7px 13px;
  border-radius: 10px;
  border: 1px solid #2f2d28;
  font-size: 13px;
  color: var(--ap-ink2);
  transition: all 0.25s;
}
.ft-evs button.on {
  border-color: var(--hi);
  background: color-mix(in srgb, var(--hi) 14%, transparent);
  color: var(--ap-ink);
}
.ft-recs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}
.ft-wr {
  display: flex;
  justify-content: center;
  gap: 20px;
  padding: 30px;
  border-radius: 22px;
  background: radial-gradient(70% 60% at 50% 100%, color-mix(in srgb, var(--hi) 16%, transparent), transparent), #151412;
  border: 1px solid #262420;
}
.ft-wr-b {
  margin-top: 40px;
}
.ft-src {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.ft-src-c {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 130px;
  justify-content: flex-end;
  padding: 20px;
  border-radius: 22px;
  border: 1px solid var(--ap-line);
  background: linear-gradient(160deg, color-mix(in srgb, var(--sc) 22%, var(--ap-card)), var(--ap-card) 70%);
}
.ft-src-c b {
  font-family: var(--disp);
  font-size: 24px;
  letter-spacing: -0.02em;
}
.ft-src-c span {
  font-size: 13px;
  color: var(--ap-ink2);
}

.ft-sec {
  max-width: 1100px;
  margin: 0 auto;
  padding: 120px clamp(16px, 3vw, 40px) 0;
}
.ft-sh h2 {
  margin: 12px 0 30px;
  font-size: clamp(34px, 4vw, 58px);
}
.ft-table {
  border-radius: 22px;
  border: 1px solid #262420;
  overflow: hidden;
}
.tr {
  display: grid;
  grid-template-columns: 1.3fr 1fr 1.2fr 1fr;
  border-top: 1px solid #262420;
}
.tr:first-child {
  border-top: 0;
}
.tr span {
  padding: 16px 18px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.tr span:first-child {
  color: var(--ap-ink);
  font-weight: 600;
}
.tr .us {
  background: color-mix(in srgb, var(--hi) 9%, #151412);
  color: var(--ap-ink);
  font-weight: 600;
}
.th span {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.th .us {
  color: var(--hi);
}
.ft-faq-g {
  display: grid;
  gap: 10px;
}
details {
  padding: 18px 22px;
  border-radius: 16px;
  border: 1px solid #262420;
  background: #151412;
}
summary {
  cursor: pointer;
  font-family: var(--disp);
  font-weight: 700;
  font-size: 19px;
  letter-spacing: -0.01em;
}
details p {
  margin: 10px 0 0;
  font-size: 15px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.ft-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  padding: 160px 16px 140px;
  text-align: center;
}
.ft-end h2 {
  font-size: clamp(40px, 6vw, 84px);
}
.ft-end small {
  font-size: 13px;
  color: var(--ap-mute);
}
.ft-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 3vw, 40px);
  border-top: 1px solid #262420;
  font-size: 12px;
  color: var(--ap-mute);
}
.ft-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 1100px) {
  .ft-body {
    grid-template-columns: minmax(0, 1fr);
  }
  .ft-rail {
    display: none;
  }
  .ft-p {
    grid-template-columns: minmax(0, 1fr);
    gap: 26px;
  }
  .ft-p-copy {
    position: static;
  }
}
@media (max-width: 640px) {
  .ft-row,
  .ft-p-demo.ready .ft-row,
  .ft-recs,
  .ft-src {
    grid-template-columns: minmax(0, 1fr);
  }
  .ft-wr-b {
    display: none !important;
  }
  .tr {
    grid-template-columns: 1fr 1fr 1fr;
  }
  .tr span:first-child {
    grid-column: 1 / -1;
    padding-bottom: 4px;
  }
  .tr.th span:first-child {
    display: none;
  }
  .tr span {
    padding: 10px 12px;
    font-size: 13px;
  }
  .ft-p {
    padding: 50px 0;
  }
}
</style>
