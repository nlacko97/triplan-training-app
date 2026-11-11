<script setup lang="ts">
/**
 * Landing design "Ask" (dark, conversation-led, generalist). The page is a
 * chat with the coach. Each question scrolls in, the coach shows which of its
 * tools it used on your data, then answers with a live app card: readiness,
 * a plan swap, a ride read back, run form, a workout, the notebook, a week
 * redraft, a shared session. A side index tracks where you are.
 */
import { APP_DARK } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Ask · A coach that knows your training',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:ital,wght@0,400..900;1,400..900&display=swap' },
  ],
})

type Q = { q: string; tools: string[]; a: string; kind: string; short: string }
const THREAD: Q[] = [
  { short: 'Why easy?', q: 'Why is today easy? I feel fine.', tools: ['get_wellness_trend', 'get_week_plan'], a: 'Your HRV has been under your 60-day normal for three mornings and you slept 5h41. Feeling fine is real, but the numbers say absorb last week first. The threshold run moves to Wednesday.', kind: 'ready' },
  { short: 'Swap days', q: 'Can I swap Tuesday and Wednesday? Dentist on Tuesday evening.', tools: ['get_week_plan', 'plan rules'], a: 'Yes. Here’s the swap. It passes the rules, so you can apply it as it is.', kind: 'swap' },
  { short: 'The ride', q: 'How did yesterday’s threshold ride go?', tools: ['get_activity_detail', 'get_activity_segments'], a: 'Solid. Three reps, rep 3 within 2 W of rep 1, heart rate drift 3.1%. That’s ready for 3×15′ next week.', kind: 'ride' },
  { short: 'Run form', q: 'Am I bouncing when I run?', tools: ['get_activities', 'technique'], a: 'A little. At your usual pace you bounce about 1.2 cm more than runners at the same speed. Cadence is the cheapest fix: try +5% on easy runs for two weeks.', kind: 'form' },
  { short: 'A workout', q: 'Write me a track session for Thursday.', tools: ['check_workout'], a: '3×1k at threshold with 3′ jogs. Targets are at your paces, and it’s ready to send to your watch.', kind: 'build' },
  { short: 'Memory', q: 'What do you remember about my knee?', tools: ['get_notes'], a: 'It’s in the notebook. You can read, edit or archive anything I keep about you.', kind: 'notes' },
  { short: 'Travel', q: 'I’m away Tuesday to Thursday. Gym, no bike.', tools: ['get_week_plan', 'draft_week'], a: 'Drafted. Quality moves before you fly, the hotel days are short, the long day stays. Accept it on the Plan page.', kind: 'week' },
  { short: 'Friends', q: 'Maya wants to join Thursday’s track.', tools: ['shared session'], a: 'Invite sent. Same session, each of you at your own paces.', kind: 'shared' },
]
const ROTATE = ['Why is today easy?', 'Can I move my long run?', 'Was that ride any good?', 'What should I eat before a race?', 'Plan next week around a trip']

/* hero input types questions on a loop */
const typed = ref('')
let ti: ReturnType<typeof setTimeout> | undefined
function typeLoop(n = 0, c = 0, back = false) {
  const s = ROTATE[n % ROTATE.length]!
  typed.value = s.slice(0, c)
  if (!back && c < s.length) ti = setTimeout(() => typeLoop(n, c + 1), 55)
  else if (!back) ti = setTimeout(() => typeLoop(n, c, true), 1600)
  else if (c > 0) ti = setTimeout(() => typeLoop(n, c - 1, true), 22)
  else ti = setTimeout(() => typeLoop(n + 1, 0), 300)
}

/* thread: each exchange arms when it scrolls in, coach "types" then answers */
const stage = ref<number[]>(THREAD.map(() => 0))
const current = ref(0)
const items = ref<HTMLElement[]>([])
let io: IntersectionObserver | undefined
let cur: IntersectionObserver | undefined
const timers: ReturnType<typeof setTimeout>[] = []
function arm(i: number) {
  if (stage.value[i]) return
  const set = (v: number) => (stage.value = stage.value.map((x, k) => (k === i ? v : x)))
  set(1)
  timers.push(setTimeout(() => set(2), 700))
  timers.push(setTimeout(() => set(3), 1700))
}
function jump(i: number) {
  items.value[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
onMounted(() => {
  typeLoop()
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduce || !('IntersectionObserver' in window)) {
    stage.value = THREAD.map(() => 3)
    return
  }
  io = new IntersectionObserver(
    (es) => es.forEach((e) => e.isIntersecting && arm(Number((e.target as HTMLElement).dataset.i))),
    { threshold: 0.25 },
  )
  cur = new IntersectionObserver(
    (es) => es.forEach((e) => e.isIntersecting && (current.value = Number((e.target as HTMLElement).dataset.i))),
    { rootMargin: '-45% 0px -50% 0px' },
  )
  items.value.forEach((el) => {
    io!.observe(el)
    cur!.observe(el)
  })
})
onBeforeUnmount(() => {
  clearTimeout(ti)
  timers.forEach(clearTimeout)
  io?.disconnect()
  cur?.disconnect()
})
</script>

<template>
  <div class="ak" :style="APP_DARK">
    <header class="ak-bar">
      <NuxtLink to="/welcome" class="ak-logo"><i>?</i>Ask</NuxtLink>
      <nav>
        <NuxtLink to="/welcome/features">Features</NuxtLink>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="ak-btn ak-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="ak-hero">
      <p class="ak-k">An AI coach that reads your actual training</p>
      <h1>Ask it anything.<br /><span>It has read every session.</span></h1>
      <p class="ak-lede">Every ride, run and swim, your sleep and HRV, your plan and the notes it keeps on you. Ask in plain words. It answers with your numbers, and it never changes your plan without your OK.</p>
      <div class="ak-input" aria-hidden="true">
        <span class="ph">{{ typed }}<i /></span>
        <b><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" /></svg></b>
      </div>
      <div class="ak-cta">
        <NuxtLink to="/register" class="ak-btn">Request access</NuxtLink>
        <span>Free in beta · runners, cyclists and triathletes</span>
      </div>
      <p class="ak-down">Scroll the conversation ↓</p>
    </section>

    <div class="ak-body">
      <aside class="ak-index" aria-label="Questions">
        <small>This conversation</small>
        <button v-for="(t, i) in THREAD" :key="t.short" :class="{ on: current === i, done: stage[i] === 3 }" @click="jump(i)">
          <i>{{ String(i + 1).padStart(2, '0') }}</i>{{ t.short }}
        </button>
      </aside>

      <ol class="ak-thread">
        <li v-for="(t, i) in THREAD" :key="t.q" ref="items" :data-i="i" class="ak-ex" :class="`st${stage[i]}`">
          <p class="me">{{ t.q }}</p>
          <div class="tools">
            <span v-for="tool in t.tools" :key="tool"><i>✓</i>{{ tool }}</span>
          </div>
          <div class="coach">
            <span class="av">C</span>
            <div class="dots"><i /><i /><i /></div>
            <div class="ans">
              <p>{{ t.a }}</p>
              <div class="ak-card" :class="t.kind">
                <template v-if="t.kind === 'ready'">
                  <LandingAppRing strained :size="150" />
                  <LandingAppHrv :height="110" />
                </template>
                <LandingAppProposal v-else-if="t.kind === 'swap' && stage[i] === 3" :ask="false" />
                <template v-else-if="t.kind === 'ride'">
                  <LandingAppTelemetry compact />
                  <LandingAppZones :show="stage[i] === 3" :decoupling="false" />
                </template>
                <LandingAppForm v-else-if="t.kind === 'form'" :show="stage[i] === 3" />
                <LandingAppBuilder v-else-if="t.kind === 'build'" :play="stage[i] === 3" />
                <LandingAppNotebook v-else-if="t.kind === 'notes'" :count="2" />
                <LandingAppWeek v-else-if="t.kind === 'week'" event="travel" ghosts :rows-below="600" />
                <LandingAppShared v-else-if="t.kind === 'shared'" :resolved="stage[i] === 3" />
              </div>
            </div>
          </div>
        </li>
      </ol>
    </div>

    <section class="ak-trust">
      <LandingReveal
v-for="(c, i) in [
        ['Your numbers, not guesses', 'The coach reads your data through tools. If a reply quotes a pace or heart rate that isn’t in your data, it gets sent back and rewritten.'],
        ['Nothing changes on its own', 'Plan edits arrive as cards. You apply them, and one tap undoes them.'],
        ['A notebook you can read', 'Injuries, races, preferences. Everything it keeps about you is in Settings, editable.'],
        ['Bring your own AI', 'Prefer Claude or ChatGPT? Connect it over MCP and it gets the same tools.'],
      ]" :key="c[0]" class="ak-trust-c" :style="{ transitionDelay: `${i * 0.08}s` }">
        <b>{{ c[0] }}</b>
        <p>{{ c[1] }}</p>
      </LandingReveal>
    </section>

    <section class="ak-end">
      <h2>What would you <span>ask first?</span></h2>
      <NuxtLink to="/register" class="ak-btn">Request access</NuxtLink>
    </section>

    <footer class="ak-foot">
      <span>Ask · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.ak {
  --disp: 'Schibsted Grotesk', 'Sora', sans-serif;
  --hi: #9d8cff;
  --hi2: #57d6c3;
  min-height: 100vh;
  background:
    radial-gradient(70% 40% at 50% 0%, rgba(157, 140, 255, 0.16), transparent 70%),
    #0d0d12;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.ak-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.ak-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--disp);
  font-weight: 800;
  font-size: 22px;
}
.ak-logo i {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 10px 10px 10px 3px;
  background: var(--hi);
  color: #0d0d12;
  font-style: normal;
  font-size: 16px;
  font-weight: 900;
}
.ak-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.ak-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--hi);
  color: #0d0d12;
  font-weight: 700;
  font-size: 15px;
  transition:
    transform 0.2s,
    box-shadow 0.2s;
}
.ak-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 40px -10px var(--hi);
}
.ak-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.ak-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--hi2);
}
h1,
h2 {
  font-family: var(--disp);
  font-weight: 800;
  letter-spacing: -0.035em;
  line-height: 0.98;
}
h1 span,
h2 span {
  font-style: italic;
  font-weight: 500;
  background: linear-gradient(90deg, var(--hi), var(--hi2));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.ak-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  max-width: 980px;
  margin: 0 auto;
  padding: 70px clamp(16px, 4vw, 48px) 60px;
  text-align: center;
}
h1 {
  margin: 20px 0 22px;
  font-size: clamp(46px, 7.4vw, 108px);
}
.ak-lede {
  max-width: 640px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.ak-input {
  display: flex;
  align-items: center;
  gap: 12px;
  width: min(640px, 100%);
  margin: 36px 0 30px;
  padding: 10px 10px 10px 24px;
  border-radius: 99px;
  background: #17171f;
  border: 1px solid #2a2a38;
  box-shadow:
    0 0 0 6px rgba(157, 140, 255, 0.06),
    0 30px 80px -30px rgba(157, 140, 255, 0.5);
  text-align: left;
}
.ak-input .ph {
  flex: 1;
  min-width: 0;
  font-size: 17px;
  white-space: nowrap;
  overflow: hidden;
}
.ak-input .ph i {
  display: inline-block;
  width: 2px;
  height: 1.1em;
  margin-left: 2px;
  vertical-align: -3px;
  background: var(--hi);
  animation: ak-blink 0.9s steps(2) infinite;
}
@keyframes ak-blink {
  50% {
    opacity: 0;
  }
}
.ak-input b {
  display: grid;
  place-items: center;
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: var(--hi);
}
.ak-input svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: #0d0d12;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.ak-cta {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 16px;
  font-size: 13px;
  color: var(--ap-mute);
}
.ak-down {
  margin-top: 70px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  color: var(--ap-mute);
}

/* ── thread ── */
.ak-body {
  display: grid;
  grid-template-columns: 200px minmax(0, 880px);
  justify-content: center;
  gap: 50px;
  padding: 20px clamp(16px, 4vw, 48px) 0;
}
.ak-index {
  position: sticky;
  top: 40px;
  align-self: start;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ak-index small {
  margin-bottom: 10px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ak-index button {
  display: flex;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 10px;
  text-align: left;
  font-size: 13px;
  color: var(--ap-mute);
  transition:
    background 0.3s,
    color 0.3s;
}
.ak-index button i {
  font-style: normal;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  opacity: 0.6;
}
.ak-index button.done {
  color: var(--ap-ink2);
}
.ak-index button.on {
  background: rgba(157, 140, 255, 0.12);
  color: var(--ap-ink);
}
.ak-thread {
  margin: 0;
  padding: 0;
  list-style: none;
}
.ak-ex {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 70px 0;
  scroll-margin-top: 30px;
}
.me {
  align-self: flex-end;
  max-width: 70%;
  margin: 0;
  padding: 14px 20px;
  border-radius: 22px 22px 6px 22px;
  background: linear-gradient(135deg, var(--hi), #7a68f0);
  color: #0d0d12;
  font-family: var(--disp);
  font-weight: 600;
  font-size: clamp(18px, 2vw, 24px);
  line-height: 1.3;
  opacity: 0;
  transform: translateY(20px) scale(0.96);
  transform-origin: right bottom;
  transition:
    opacity 0.5s,
    transform 0.6s cubic-bezier(0.3, 1.3, 0.5, 1);
}
.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-left: 52px;
}
.tools span {
  display: inline-flex;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 99px;
  border: 1px solid #2a2a38;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--ap-mute);
  opacity: 0;
  transform: translateX(-10px);
  transition:
    opacity 0.4s,
    transform 0.4s;
}
.tools span:nth-child(2) {
  transition-delay: 0.25s;
}
.tools i {
  font-style: normal;
  color: var(--hi2);
}
.coach {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  gap: 14px;
}
.av {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--hi2), var(--hi));
  color: #0d0d12;
  font-weight: 800;
  opacity: 0;
  transition: opacity 0.4s;
}
.dots {
  display: none;
  gap: 5px;
  align-self: center;
  padding: 14px 18px;
  border-radius: 18px;
  background: #17171f;
  width: max-content;
}
.dots i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ap-mute);
  animation: ak-dot 1s infinite;
}
.dots i:nth-child(2) {
  animation-delay: 0.15s;
}
.dots i:nth-child(3) {
  animation-delay: 0.3s;
}
@keyframes ak-dot {
  50% {
    transform: translateY(-4px);
    opacity: 0.4;
  }
}
.ans {
  grid-column: 2;
  display: none;
}
.ans > p {
  margin: 0 0 14px;
  padding: 16px 20px;
  border-radius: 6px 22px 22px 22px;
  background: #17171f;
  border: 1px solid #23232f;
  font-size: 16px;
  line-height: 1.6;
  color: var(--ap-ink);
}
.ak-card {
  display: flex;
  gap: 14px;
  align-items: center;
  animation: ak-rise 0.7s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}
.ak-card > * {
  flex: 1;
  min-width: 0;
}
.ak-card.ready > :first-child {
  flex: none;
}
.ak-card.ride,
.ak-card.week {
  flex-direction: column;
  align-items: stretch;
}
.ak-card.ride > *,
.ak-card.week > * {
  flex: none;
}
.ak-card.swap > *,
.ak-card.shared > *,
.ak-card.form > * {
  max-width: 520px;
}
@keyframes ak-rise {
  from {
    opacity: 0;
    transform: translateY(16px);
  }
}
/* stages: 1 question, 2 tools + typing, 3 answer */
.st1 .me,
.st2 .me,
.st3 .me {
  opacity: 1;
  transform: none;
}
.st2 .tools span,
.st3 .tools span {
  opacity: 1;
  transform: none;
}
.st2 .av,
.st3 .av {
  opacity: 1;
}
.st2 .dots {
  display: flex;
}
.st3 .ans {
  display: block;
}

.ak-trust {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  max-width: 1240px;
  margin: 80px auto 0;
  padding: 0 clamp(16px, 4vw, 48px);
}
.ak-trust-c {
  padding: 24px;
  border-radius: 22px;
  background: #13131a;
  border: 1px solid #23232f;
}
.ak-trust-c b {
  font-family: var(--disp);
  font-size: 20px;
  letter-spacing: -0.02em;
}
.ak-trust-c p {
  margin: 8px 0 0;
  font-size: 14px;
  line-height: 1.55;
  color: var(--ap-ink2);
}
.ak-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 30px;
  padding: 160px 16px 140px;
  text-align: center;
}
.ak-end h2 {
  font-size: clamp(44px, 6vw, 88px);
}
.ak-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid #23232f;
  font-size: 12px;
  color: var(--ap-mute);
}
.ak-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 1000px) {
  .ak-body {
    grid-template-columns: minmax(0, 1fr);
  }
  .ak-index {
    display: none;
  }
  .ak-trust {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 640px) {
  .ak-bar nav a:not(.ak-btn) {
    display: none;
  }
  .me {
    max-width: 88%;
  }
  .coach {
    grid-template-columns: minmax(0, 1fr);
  }
  .av {
    display: none;
  }
  .ans {
    grid-column: 1;
  }
  .tools {
    margin-left: 0;
  }
  .ak-card {
    flex-direction: column;
    align-items: stretch;
  }
  .ak-card > * {
    flex: none;
  }
  .ak-card.ready > :first-child {
    align-self: center;
  }
  .ak-trust {
    grid-template-columns: minmax(0, 1fr);
  }
  .ak-ex {
    padding: 44px 0;
  }
}
</style>
