<script setup lang="ts">
/**
 * Landing concept B, "Margin Notes": an editorial notebook. A heart-rate trace
 * draws itself, then the coach's red-pen notes circle the reps that matter. A
 * route line down the margin draws as you scroll and lights each chapter:
 * it reads, it remembers, it plans, you decide (a cursor accepts the draft).
 * Cream paper by design; colours come from the light tokens.
 */
definePageMeta({ layout: false })
useHead({
  title: 'TriPlan · Your training, annotated',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    {
      rel: 'stylesheet',
      href: 'https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,300..800;1,9..144,300..700&display=swap',
    },
  ],
})

const article = ref<HTMLElement | null>(null)
const draw = ref(0)
const seen = reactive<Record<string, boolean>>({})

// Heart-rate trace for the hero plate: warm-up drift, three reps, recoveries.
const hr = (() => {
  const pts: string[] = []
  for (let x = 0; x <= 600; x += 4) {
    let y = 190 - x * 0.06
    const rep = [
      [150, 230],
      [270, 350],
      [390, 470],
    ].findIndex(([a, b]) => x >= a! && x <= b!)
    if (rep >= 0) y -= 70 + rep * 8 + Math.sin(x / 9) * 3
    else if (x > 150) y -= 25
    y += Math.sin(x / 5.3) * 2.5 + Math.cos(x / 13) * 3
    pts.push(`${x},${y.toFixed(1)}`)
  }
  return 'M' + pts.join(' L')
})()

const reps = [
  { k: 'Rep 1', pace: '4:36', hr: 162, ok: true },
  { k: 'Rep 2', pace: '4:35', hr: 164, ok: true },
  { k: 'Rep 3', pace: '4:34', hr: 166, ok: true },
  { k: 'Rep 4', pace: '4:42', hr: 168, ok: false },
]

const notes = [
  { tag: 'Injury', text: 'Left knee niggle after the track. Saturday stays gated on how it feels.', rot: -3 },
  { tag: 'Test', text: 'CSS 1:52 / 100 m since the September test. Main sets in normal mode.', rot: 2 },
  { tag: 'Physiology', text: 'Sweat sodium 560 mg/L: a low loser. Modest race sodium is enough.', rot: -1.5 },
]

const week = [
  { d: 'Mon', s: [{ t: 'swim', l: 'CSS 10×200' }] },
  { d: 'Tue', s: [{ t: 'run', l: 'Easy 40′' }], away: true },
  { d: 'Wed', s: [], away: true },
  { d: 'Thu', s: [{ t: 'run', l: 'Long 1h45' }], away: true },
  { d: 'Fri', s: [] },
  { d: 'Sat', s: [{ t: 'bike', l: '3×12′ thr' }, { t: 'run', l: 'Off the bike' }] },
  { d: 'Sun', s: [{ t: 'bike', l: 'Long 3h30' }] },
]

let io: IntersectionObserver | undefined

function onScroll() {
  const el = article.value
  if (!el) return
  const r = el.getBoundingClientRect()
  const p = (window.innerHeight * 0.6 - r.top) / r.height
  draw.value = Math.min(1, Math.max(0, p))
}

onMounted(() => {
  io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) seen[(e.target as HTMLElement).dataset.ch!] = true
    },
    { threshold: 0.35 },
  )
  document.querySelectorAll<HTMLElement>('[data-ch]').forEach((n) => io!.observe(n))
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
})
onBeforeUnmount(() => {
  io?.disconnect()
  window.removeEventListener('scroll', onScroll)
})
</script>

<template>
  <div class="mn">
    <header class="mn-bar">
      <NuxtLink to="/welcome" class="mn-brand"><span class="mn-mark">TP</span>TriPlan</NuxtLink>
      <nav>
        <span class="mn-issue">Invite-only beta</span>
        <NuxtLink to="/login">Sign in</NuxtLink>
      </nav>
    </header>

    <!-- ───────────── hero ───────────── -->
    <section class="mn-hero">
      <div class="mn-hero-copy">
        <p class="mn-kicker">The coach's notebook · Issue 01</p>
        <h1>
          Your training,
          <em>annotated</em>
          <span>by a coach who remembers.</span>
        </h1>
        <p class="mn-lede">
          TriPlan reads every session from your Garmin the way a good coach does: the reps, not the averages. It keeps notes on you, writes next
          week around your life, and sends the workouts to your watch.
        </p>
        <div class="mn-cta">
          <NuxtLink to="/register" class="mn-btn">Request an invite</NuxtLink>
          <a href="#read" class="mn-more">Read the notebook ↓</a>
        </div>
      </div>

      <figure class="mn-plate" aria-label="A heart-rate trace with a coach's notes">
        <figcaption>
          <span>Thu 3 Oct · Track</span>
          <span>3 × 1 km @ threshold</span>
        </figcaption>
        <svg viewBox="0 0 600 260" class="mn-svg">
          <g class="mn-grid">
            <line v-for="i in 5" :key="'h' + i" x1="0" x2="600" :y1="i * 44" :y2="i * 44" />
            <line v-for="i in 11" :key="'v' + i" :x1="i * 54" :x2="i * 54" y1="0" y2="260" />
          </g>
          <rect v-for="(x, i) in [150, 270, 390]" :key="'r' + i" :x="x" y="40" width="80" height="196" class="mn-rep" :style="{ animationDelay: 1.6 + i * 0.15 + 's' }" />
          <path :d="hr" class="mn-hr" pathLength="1" />
          <!-- red pen -->
          <ellipse cx="430" cy="92" rx="62" ry="34" class="mn-pen mn-pen--circle" pathLength="1" transform="rotate(-6 430 92)" />
          <path d="M478 66 C 510 30, 540 30, 560 24" class="mn-pen mn-pen--arrow" pathLength="1" />
          <path d="M150 252 H 470" class="mn-pen mn-pen--under" pathLength="1" />
        </svg>
        <p class="mn-note mn-note--a">rep 3 was the fastest <i>and</i> the HR stayed ≤ 166. Threshold is closer to 4:35 than your zones say.</p>
        <p class="mn-note mn-note--b">auto-laps ignored · these are your real reps</p>
      </figure>
    </section>

    <!-- ───────────── article with margin route ───────────── -->
    <main id="read" ref="article" class="mn-article">
      <svg class="mn-route" viewBox="0 0 40 1000" preserveAspectRatio="none" aria-hidden="true">
        <path d="M20 0 C 36 120, 4 240, 20 360 S 36 600, 20 720 S 4 900, 20 1000" class="mn-route-bg" />
        <path
          d="M20 0 C 36 120, 4 240, 20 360 S 36 600, 20 720 S 4 900, 20 1000"
          class="mn-route-fg"
          pathLength="1"
          :style="{ strokeDashoffset: 1 - draw }"
        />
      </svg>

      <!-- I. reads -->
      <section class="mn-ch" data-ch="read" :class="{ in: seen.read }">
        <div class="mn-ch-head">
          <span class="mn-num">I.</span>
          <h2>It reads the session, <em>not the summary.</em></h2>
          <p>Ask how the track went and it answers from the watch laps: what each rep was, where the heart rate went, what that says about your threshold. Small honest flags included.</p>
        </div>
        <div class="mn-card mn-laps">
          <div class="mn-laps-row mn-laps-row--h"><span>Rep</span><span>Pace</span><span>HR</span><span /></div>
          <div v-for="(r, i) in reps" :key="r.k" class="mn-laps-row" :style="{ transitionDelay: i * 0.12 + 's' }">
            <span>{{ r.k }}</span>
            <b>{{ r.pace }}</b>
            <span>{{ r.hr }}</span>
            <i :class="r.ok ? 'ok' : 'warn'">{{ r.ok ? 'on target' : 'faded 6 s' }}</i>
          </div>
          <p class="mn-hand">rep 4: you slept 5 h 40. not a fitness problem.</p>
        </div>
      </section>

      <!-- II. remembers -->
      <section class="mn-ch mn-ch--flip" data-ch="mem" :class="{ in: seen.mem }">
        <div class="mn-ch-head">
          <span class="mn-num">II.</span>
          <h2>It remembers <em>what you told it.</em></h2>
          <p>Tests, niggles, constraints, preferences. Your coach keeps a notebook you can read and edit, so the advice in March still knows what happened in October.</p>
        </div>
        <div class="mn-stack">
          <article v-for="(n, i) in notes" :key="n.tag" class="mn-index" :style="{ '--rot': n.rot + 'deg', transitionDelay: i * 0.18 + 's' }">
            <small>{{ n.tag }}</small>
            <p>{{ n.text }}</p>
          </article>
        </div>
      </section>

      <!-- III. plans -->
      <section class="mn-ch" data-ch="plan" :class="{ in: seen.plan }">
        <div class="mn-ch-head">
          <span class="mn-num">III.</span>
          <h2>It writes next week <em>around your life.</em></h2>
          <p>Away Tuesday to Thursday? Every Sunday it drafts the week from your season outline, your fatigue and your notes, then checks it: no stacked hard days, no surprise volume.</p>
        </div>
        <div class="mn-card mn-week">
          <div v-for="(d, i) in week" :key="d.d" class="mn-day" :class="{ away: d.away }">
            <small>{{ d.d }}</small>
            <span
              v-for="(s, j) in d.s"
              :key="j"
              class="mn-sess"
              :data-t="s.t"
              :style="{ transitionDelay: 0.15 + i * 0.09 + j * 0.05 + 's' }"
            >{{ s.l }}</span>
          </div>
          <div class="mn-sticky">Strasbourg, Tue–Thu<br /><i>hotel gym, no bike</i></div>
        </div>
      </section>

      <!-- IV. decide -->
      <section class="mn-ch mn-ch--flip" data-ch="ok" :class="{ in: seen.ok }">
        <div class="mn-ch-head">
          <span class="mn-num">IV.</span>
          <h2>Nothing changes <em>until you say so.</em></h2>
          <p>Every plan is a draft. Read the reasoning, tweak it, accept it. Accepted sessions become structured workouts on your Garmin, ready before you wake up.</p>
        </div>
        <div class="mn-card mn-draft">
          <p class="mn-draft-k">Draft · week 3 · 14.2 h · 690 load</p>
          <p class="mn-draft-t">Block B, week 1. Threshold run work starts, Thursday long run before the trip.</p>
          <button type="button" class="mn-accept" tabindex="-1">
            <span class="a">Accept &amp; send to watch</span>
            <span class="b">✓ On your Garmin</span>
          </button>
          <span class="mn-cursor" aria-hidden="true" />
        </div>
      </section>
    </main>

    <section class="mn-close">
      <h2>Start the <em>notebook.</em></h2>
      <p>A small invite-only beta for triathletes who train with Garmin. Bring your history; your coach reads it on day one.</p>
      <div class="mn-cta">
        <NuxtLink to="/register" class="mn-btn">Request an invite</NuxtLink>
        <NuxtLink to="/login" class="mn-more">I have an account →</NuxtLink>
      </div>
    </section>

    <footer class="mn-foot">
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
.mn {
  /* Fixed palette: this page looks the same in light and dark mode. */
  --mn-accent: 206 40 27;
  --mn-positive: 31 106 61;
  --mn-positive-soft: 229 245 234;
  --mn-sport-bike: 26 92 53;
  --mn-sport-run: 206 40 27;
  --mn-sport-swim: 46 92 126;
  --mn-warn: 168 84 0;
  --mn-warn-soft: 251 233 216;

  --paper: 246 242 232;
  --ink: 22 20 17;
  --soft: 98 92 82;
  --rule: 222 214 196;
  --pen: var(--mn-accent);
  background:
    radial-gradient(circle at 20% 10%, rgb(255 255 255 / 0.6), transparent 40%),
    rgb(var(--paper));
  color: rgb(var(--ink));
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
  min-height: 100dvh;
}
.mn :where(h1, h2) {
  font-family: 'Fraunces', Georgia, serif;
  font-weight: 340;
  font-variation-settings: 'opsz' 144;
  letter-spacing: -0.02em;
}
.mn :where(h1, h2) em {
  font-style: italic;
  color: rgb(var(--pen));
  font-weight: 400;
}

.mn-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px clamp(16px, 5vw, 64px);
  border-bottom: 1px solid rgb(var(--rule));
  font-size: 13px;
}
.mn-bar nav {
  display: flex;
  gap: 22px;
  align-items: center;
}
.mn-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 600;
}
.mn-mark {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgb(var(--ink));
  color: rgb(var(--paper));
  font-size: 11px;
}
.mn-issue {
  display: none;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: rgb(var(--soft));
}
@media (min-width: 720px) {
  .mn-issue {
    display: inline;
  }
}

/* hero */
.mn-hero {
  display: grid;
  gap: 48px;
  padding: clamp(40px, 8vw, 96px) clamp(16px, 5vw, 64px);
  align-items: center;
}
@media (min-width: 1000px) {
  .mn-hero {
    grid-template-columns: 1fr 1.05fr;
  }
}
.mn-kicker,
.mn-num,
.mn-draft-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: rgb(var(--soft));
}
.mn-hero h1 {
  font-size: clamp(3rem, 8.4vw, 7rem);
  line-height: 0.92;
  margin: 18px 0 26px;
}
.mn-hero h1 em {
  display: inline-block;
  animation: mn-ink 1.2s 0.3s both;
}
.mn-hero h1 span {
  display: block;
  font-size: 0.42em;
  line-height: 1.1;
  margin-top: 14px;
  color: rgb(var(--soft));
}
.mn-lede {
  max-width: 520px;
  font-size: 16px;
  line-height: 1.7;
}
.mn-cta {
  display: flex;
  flex-wrap: wrap;
  gap: 22px;
  align-items: center;
  margin-top: 30px;
}
.mn-btn {
  padding: 15px 24px;
  border-radius: 999px;
  background: rgb(var(--ink));
  color: rgb(var(--paper));
  font-weight: 500;
  font-size: 14px;
  transition: background 0.2s, transform 0.2s;
}
.mn-btn:hover {
  background: rgb(var(--pen));
  transform: rotate(-1.5deg);
}
.mn-more {
  font-size: 14px;
  border-bottom: 1px solid currentColor;
}

.mn-plate {
  position: relative;
  margin: 0;
  padding: 22px 22px 70px;
  background: white;
  border-radius: 6px;
  box-shadow:
    0 1px 0 rgb(var(--rule)),
    0 30px 60px -30px rgb(var(--ink) / 0.35);
  transform: rotate(0.8deg);
  animation: mn-drop 1s 0.2s both;
}
.mn-plate figcaption {
  display: flex;
  justify-content: space-between;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: rgb(var(--soft));
  margin-bottom: 12px;
}
.mn-svg {
  width: 100%;
  height: auto;
  overflow: visible;
}
.mn-grid line {
  stroke: rgb(var(--rule));
  stroke-width: 1;
}
.mn-rep {
  fill: rgb(var(--mn-sport-run) / 0.07);
  transform-origin: bottom;
  transform-box: fill-box;
  animation: mn-bar 0.7s both;
}
.mn-hr {
  fill: none;
  stroke: rgb(var(--ink));
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-dasharray: 1;
  animation: mn-draw 2.4s 0.6s cubic-bezier(0.6, 0, 0.3, 1) both;
}
.mn-pen {
  fill: none;
  stroke: rgb(var(--pen));
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-dasharray: 1;
  animation: mn-draw 0.8s both;
}
.mn-pen--circle {
  animation-delay: 3.1s;
}
.mn-pen--arrow {
  animation-delay: 3.7s;
}
.mn-pen--under {
  animation-delay: 4.2s;
  stroke-width: 2;
}
.mn-note {
  position: absolute;
  font-family: 'Fraunces', serif;
  font-style: italic;
  color: rgb(var(--pen));
  line-height: 1.25;
  animation: mn-ink 0.8s both;
}
.mn-note--a {
  top: -26px;
  right: -8px;
  width: min(250px, 60%);
  padding: 12px 14px;
  background: rgb(var(--paper));
  border-radius: 4px;
  transform: rotate(-2.5deg);
  font-size: 15px;
  box-shadow: 0 10px 24px -14px rgb(var(--ink) / 0.4);
  animation-delay: 4s;
}
.mn-note--b {
  left: 22px;
  bottom: 22px;
  font-size: 14px;
  animation-delay: 4.6s;
}

/* article */
.mn-article {
  position: relative;
  padding: 40px clamp(16px, 5vw, 64px) 40px clamp(56px, 8vw, 120px);
}
.mn-route {
  position: absolute;
  left: clamp(12px, 3vw, 48px);
  top: 0;
  width: 40px;
  height: 100%;
}
.mn-route path {
  fill: none;
  stroke-width: 2.5;
  vector-effect: non-scaling-stroke;
}
.mn-route-bg {
  stroke: rgb(var(--rule));
  stroke-dasharray: 4 6;
}
.mn-route-fg {
  stroke: rgb(var(--pen));
  stroke-dasharray: 1;
  transition: stroke-dashoffset 0.15s linear;
}

.mn-ch {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 36px;
  align-items: center;
  padding: clamp(60px, 10vw, 130px) 0;
  border-top: 1px solid rgb(var(--rule));
}
@media (min-width: 900px) {
  .mn-ch {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .mn-ch--flip .mn-ch-head {
    order: 2;
  }
}
.mn-ch-head {
  opacity: 0;
  transform: translateY(30px);
  transition: all 0.8s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.mn-ch.in .mn-ch-head {
  opacity: 1;
  transform: none;
}
.mn-ch h2 {
  font-size: clamp(2.2rem, 5vw, 3.8rem);
  line-height: 1;
  margin: 12px 0 18px;
}
.mn-ch h2 em {
  display: block;
}
.mn-ch-head p {
  max-width: 470px;
  line-height: 1.7;
  color: rgb(var(--soft));
}
.mn-num {
  color: rgb(var(--pen));
  font-size: 13px;
}
.mn-card {
  position: relative;
  background: white;
  border-radius: 6px;
  padding: 24px;
  box-shadow: 0 24px 50px -30px rgb(var(--ink) / 0.35);
}

.mn-laps-row {
  display: grid;
  grid-template-columns: 1fr 1fr 0.7fr 1.2fr;
  align-items: center;
  padding: 12px 0;
  border-bottom: 1px solid rgb(var(--rule));
  font-family: 'JetBrains Mono', monospace;
  font-size: 13px;
  opacity: 0;
  transform: translateX(-20px);
  transition: all 0.5s;
}
.mn-ch.in .mn-laps-row {
  opacity: 1;
  transform: none;
}
.mn-laps-row--h {
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: rgb(var(--soft));
}
.mn-laps-row b {
  font-size: 18px;
  font-weight: 600;
}
.mn-laps-row i {
  justify-self: end;
  font-style: normal;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  padding: 4px 8px;
  border-radius: 99px;
}
.mn-laps-row i.ok {
  background: rgb(var(--mn-positive-soft));
  color: rgb(var(--mn-positive));
}
.mn-laps-row i.warn {
  background: rgb(var(--mn-warn-soft));
  color: rgb(var(--mn-warn));
}
.mn-hand {
  margin-top: 18px;
  font-family: 'Fraunces', serif;
  font-style: italic;
  font-size: 18px;
  color: rgb(var(--pen));
  transform: rotate(-1.5deg);
  opacity: 0;
  transition: opacity 0.6s 0.8s;
}
.mn-ch.in .mn-hand {
  opacity: 1;
}

.mn-stack {
  display: grid;
  justify-items: center;
}
.mn-index {
  position: relative;
  width: min(380px, 92%);
  padding: 22px 22px 26px;
  background: white;
  background-image: repeating-linear-gradient(transparent 0 27px, rgb(var(--mn-sport-swim) / 0.15) 27px 28px);
  border-top: 3px solid rgb(var(--pen) / 0.5);
  box-shadow: 0 18px 40px -24px rgb(var(--ink) / 0.5);
  opacity: 0;
  transform: translateY(120px) rotate(14deg);
  transition: all 0.9s cubic-bezier(0.2, 0.8, 0.25, 1.15);
}
.mn-index + .mn-index {
  margin-top: -14px;
}
.mn-ch.in .mn-index {
  opacity: 1;
  transform: rotate(var(--rot));
}
.mn-index small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: rgb(var(--pen));
}
.mn-index p {
  font-family: 'Fraunces', serif;
  font-size: 18px;
  line-height: 1.5;
  margin-top: 6px;
}

.mn-week {
  display: grid;
  grid-template-columns: repeat(7, minmax(68px, 1fr));
  overflow-x: auto;
  gap: 6px;
  padding: 18px 14px 80px;
}
.mn-day {
  display: grid;
  align-content: start;
  gap: 6px;
  min-height: 160px;
  padding: 8px 4px;
  border-radius: 4px;
}
.mn-day.away {
  background: repeating-linear-gradient(-45deg, transparent 0 6px, rgb(var(--mn-warn) / 0.08) 6px 12px);
}
.mn-day small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  text-transform: uppercase;
  color: rgb(var(--soft));
  text-align: center;
}
.mn-sess {
  font-size: 10.5px;
  line-height: 1.25;
  padding: 7px 6px;
  border-radius: 4px;
  color: white;
  opacity: 0;
  transform: translateY(-40px) scale(0.9);
  transition: all 0.55s cubic-bezier(0.3, 1.4, 0.5, 1);
}
.mn-sess[data-t='swim'] {
  background: rgb(var(--mn-sport-swim));
}
.mn-sess[data-t='bike'] {
  background: rgb(var(--mn-sport-bike));
}
.mn-sess[data-t='run'] {
  background: rgb(var(--mn-sport-run));
}
.mn-ch.in .mn-sess {
  opacity: 1;
  transform: none;
}
.mn-sticky {
  position: absolute;
  left: 18%;
  bottom: 14px;
  padding: 10px 14px;
  background: rgb(255 226 120);
  font-family: 'Fraunces', serif;
  font-size: 15px;
  line-height: 1.25;
  transform: rotate(-3deg) scale(0.6);
  opacity: 0;
  box-shadow: 0 10px 20px -10px rgb(var(--ink) / 0.5);
  transition: all 0.6s 1s cubic-bezier(0.3, 1.6, 0.5, 1);
}
.mn-ch.in .mn-sticky {
  opacity: 1;
  transform: rotate(-3deg);
}
.mn-sticky i {
  font-size: 13px;
  color: rgb(var(--soft));
}

.mn-draft {
  padding: 28px;
}
.mn-draft-t {
  font-family: 'Fraunces', serif;
  font-size: 22px;
  line-height: 1.3;
  margin: 12px 0 26px;
}
.mn-accept {
  position: relative;
  width: 100%;
  height: 54px;
  border-radius: 999px;
  background: rgb(var(--ink));
  color: rgb(var(--paper));
  font-weight: 500;
  overflow: hidden;
  cursor: default;
}
.mn-accept span {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  transition: transform 0.5s cubic-bezier(0.6, 0, 0.3, 1);
}
.mn-accept .b {
  background: rgb(var(--mn-positive));
  transform: translateY(100%);
}
.mn-ch.in .mn-accept .a {
  transform: translateY(-100%);
  transition-delay: 2.1s;
}
.mn-ch.in .mn-accept .b {
  transform: none;
  transition-delay: 2.1s;
}
.mn-cursor {
  position: absolute;
  width: 22px;
  height: 22px;
  right: 10%;
  bottom: 10%;
  background: rgb(var(--ink));
  clip-path: polygon(0 0, 0 78%, 24% 60%, 42% 100%, 56% 94%, 38% 55%, 70% 55%);
  opacity: 0;
}
.mn-ch.in .mn-cursor {
  animation: mn-cursor 2.4s 0.4s both;
}

.mn-close {
  padding: clamp(80px, 12vw, 160px) clamp(16px, 5vw, 64px);
  text-align: center;
  border-top: 1px solid rgb(var(--rule));
}
.mn-close h2 {
  font-size: clamp(3rem, 10vw, 8rem);
  line-height: 0.9;
}
.mn-close p {
  max-width: 520px;
  margin: 22px auto 0;
  line-height: 1.7;
  color: rgb(var(--soft));
}
.mn-close .mn-cta {
  justify-content: center;
}
.mn-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  justify-content: space-between;
  padding: 24px clamp(16px, 5vw, 64px);
  border-top: 1px solid rgb(var(--rule));
  font-size: 12px;
  color: rgb(var(--soft));
}
.mn-foot nav {
  display: flex;
  gap: 18px;
}

@keyframes mn-draw {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}
@keyframes mn-ink {
  from {
    opacity: 0;
    filter: blur(6px);
    transform: translateY(6px) rotate(-2deg);
  }
}
@keyframes mn-drop {
  from {
    opacity: 0;
    transform: translateY(40px) rotate(4deg);
  }
}
@keyframes mn-bar {
  from {
    transform: scaleY(0);
  }
}
@keyframes mn-cursor {
  0% {
    opacity: 0;
    transform: translate(80px, 90px);
  }
  20% {
    opacity: 1;
  }
  70% {
    transform: translate(-40%, -60px);
  }
  76% {
    transform: translate(-40%, -60px) scale(0.8);
  }
  84% {
    transform: translate(-40%, -60px) scale(1);
  }
  100% {
    opacity: 0;
    transform: translate(-40%, -60px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .mn *,
  .mn *::before {
    animation: none !important;
    transition: none !important;
  }
  .mn-hr,
  .mn-pen {
    stroke-dashoffset: 0;
  }
}
</style>
