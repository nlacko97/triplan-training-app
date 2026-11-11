<script setup lang="ts">
/**
 * Landing design "Tandem" (dark split, generalist + friends). Two athletes,
 * one runner and one triathlete, side by side: each with their own coach,
 * own morning, own week, and one session they share. Reactions float across the
 * seam. Covers the friends feed and its privacy rule, shared sessions with
 * per-athlete targets, invites, and the solo coaching underneath.
 */
import { APP_DARK } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Tandem · Train together, coached apart',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=DM+Serif+Display:ital@0;1&display=swap' },
  ],
})

const SEES = ['Sport and title', 'Date and time of day', 'Moving time and distance', 'Pace or speed', 'Elevation', 'Load, if you choose']
const NEVER = ['Heart rate', 'HRV, sleep, resting HR', 'Your map and GPS', 'Your plan', 'Coach chat and notes', 'How it felt']

/* reactions hop across the seam */
const KINDS = ['nod', 'fire', 'quick', 'grit', 'flow'] as const
const hops = ref<{ id: number; y: number; dir: 1 | -1; kind: (typeof KINDS)[number] }[]>([])
let n = 0
let hopT: ReturnType<typeof setInterval> | undefined
function hop(dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1) {
  const id = ++n
  hops.value.push({ id, y: 20 + Math.random() * 60, dir, kind: KINDS[id % KINDS.length]! })
  setTimeout(() => (hops.value = hops.value.filter((h) => h.id !== id)), 2200)
}

/* invite link copy */
const copied = ref(false)
function copy() {
  copied.value = true
  setTimeout(() => (copied.value = false), 1800)
}
onMounted(() => {
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) hopT = setInterval(() => hop(), 1600)
})
onBeforeUnmount(() => clearInterval(hopT))
</script>

<template>
  <div class="td" :style="APP_DARK">
    <header class="td-bar">
      <NuxtLink to="/welcome" class="td-logo"><i /><i />Tandem</NuxtLink>
      <nav>
        <NuxtLink to="/welcome/features">Features</NuxtLink>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="td-btn td-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="td-hero">
      <div class="td-half l">
        <p class="td-tag"><i>MA</i>Maya · runner · rested</p>
        <LandingAppPhone time="6:52" tab="plan" :width="300">
          <div class="td-scr"><LandingAppToday mode="run" stack :vitals="false" /></div>
        </LandingAppPhone>
      </div>
      <div class="td-mid">
        <p class="td-k">AI coaching · runners, cyclists, triathletes</p>
        <h1>Train <em>together.</em><br />Coached apart.</h1>
        <p class="td-lede">Your own plan, your own coach, your own recovery. Shared with the people you train with: their sessions in your feed, reactions both ways, and Thursday’s track at each of your paces.</p>
        <div class="td-cta">
          <NuxtLink to="/register" class="td-btn">Request access</NuxtLink>
          <button class="td-kudo" @click="hop(1)">Send a nod ↗</button>
        </div>
        <div class="td-seam" aria-hidden="true">
          <span v-for="h in hops" :key="h.id" class="hop" :class="h.dir > 0 ? 'r' : 'l'" :style="{ top: `${h.y}%` }"><FriendsReactionGlyph :kind="h.kind" :size="24" /></span>
        </div>
      </div>
      <div class="td-half r">
        <p class="td-tag"><i>YO</i>You · triathlete · rough night</p>
        <LandingAppPhone time="6:52" tab="plan" :width="300">
          <div class="td-scr"><LandingAppToday mode="tri" strained stack :vitals="false" /></div>
        </LandingAppPhone>
      </div>
    </section>

    <section class="td-sec td-share">
      <LandingReveal class="td-head c">
        <p class="td-k">Train with…</p>
        <h2>Same session. <em>Your own paces.</em></h2>
        <p>Invite a friend to a session. Targets written as a share of threshold resolve against each athlete’s own numbers, and it lands on both plans. If it clashes with a hard day, you get a warning, not a mess.</p>
      </LandingReveal>
      <LandingReveal class="td-share-g">
        <div class="td-pace l"><small>Maya’s reps</small><b>4:50–5:05</b><span>/km · threshold 4:50</span></div>
        <LandingAppShared autoplay />
        <div class="td-pace r"><small>Your reps</small><b>4:30–4:44</b><span>/km · threshold 4:30</span></div>
      </LandingReveal>
    </section>

    <section class="td-sec">
      <LandingReveal class="td-head">
        <p class="td-k">Two weeks</p>
        <h2>Same Tuesday. <em>Different weeks.</em></h2>
        <p>Each of you has a coach that knows only you. Maya’s Thursday got squeezed; you’re away midweek. Both weeks bend, by the same rules, in different directions.</p>
      </LandingReveal>
      <div class="td-weeks">
        <LandingReveal class="td-wk l">
          <p class="td-tag"><i>MA</i>“Thursday is chaos. 40 minutes, tops.”</p>
          <LandingAppWeek mode="run" event="busy" ghosts :rows-below="9999" :today="null" />
        </LandingReveal>
        <LandingReveal class="td-wk r">
          <p class="td-tag"><i>YO</i>“Away Tuesday to Thursday. Gym, no bike.”</p>
          <LandingAppWeek mode="tri" event="travel" ghosts :rows-below="9999" :today="null" />
        </LandingReveal>
      </div>
    </section>

    <section class="td-sec">
      <div class="td-feed">
        <LandingReveal class="td-head">
          <p class="td-k">The feed</p>
          <h2>Reactions, <em>not comparisons.</em></h2>
          <p>Friends see what you did, never how your body is doing. You choose per friend whether they see sessions, or sessions with load.</p>
          <div class="td-priv">
            <div>
              <small>Friends see</small>
              <ul><li v-for="s in SEES" :key="s"><i>✓</i>{{ s }}</li></ul>
            </div>
            <div class="never">
              <small>Never</small>
              <ul><li v-for="s in NEVER" :key="s"><i>✕</i>{{ s }}</li></ul>
            </div>
          </div>
        </LandingReveal>
        <LandingReveal><LandingAppFriends :count="3" :privacy="false" /></LandingReveal>
      </div>
    </section>

    <section class="td-sec">
      <LandingReveal class="td-head">
        <p class="td-k">Underneath</p>
        <h2>And when you train alone, <em>it’s all yours.</em></h2>
        <p>A morning check against your own baseline. Every session read back. A notebook of what the coach knows about you, that only you can see.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="td-solo">
        <div class="td-ring"><LandingAppRing :strained="shown" :size="180" /></div>
        <LandingAppDebrief />
        <LandingAppNotebook :writing="shown" :count="1" />
      </LandingReveal>
    </section>

    <section class="td-end">
      <h2>Bring <em>someone.</em></h2>
      <div class="td-invite">
        <small>Your invite link · single use</small>
        <div class="row">
          <code>triplan.app/invite/k7f2-maya</code>
          <button :class="{ ok: copied }" @click="copy">{{ copied ? 'Copied ✓' : 'Copy' }}</button>
        </div>
        <p>They join with the link, even while sign-ups are invite-only.</p>
      </div>
      <NuxtLink to="/register" class="td-btn">Request access</NuxtLink>
    </section>

    <footer class="td-foot">
      <span>Tandem · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.td {
  --serif: 'DM Serif Display', Georgia, serif;
  --vio: #b48cff;
  --cor: #ff7a59;
  min-height: 100vh;
  background: #0f0d12;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.td-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.td-logo {
  display: inline-flex;
  align-items: center;
  font-family: var(--serif);
  font-size: 26px;
}
.td-logo i {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2.5px solid var(--vio);
}
.td-logo i + i {
  margin: 0 10px 0 -6px;
  border-color: var(--cor);
}
.td-bar nav {
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.td-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: linear-gradient(90deg, var(--vio), var(--cor));
  color: #120b10;
  font-weight: 700;
  font-size: 15px;
  transition:
    transform 0.2s,
    box-shadow 0.2s;
}
.td-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 40px -12px var(--cor);
}
.td-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.td-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
h1,
h2 {
  font-family: var(--serif);
  font-weight: 400;
  line-height: 1;
  letter-spacing: -0.01em;
}
h1 em,
h2 em {
  background: linear-gradient(90deg, var(--vio), var(--cor));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.td-tag {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 16px;
  font-size: 13px;
  color: var(--ap-ink2);
}
.td-tag i {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--vio);
  color: #120b10;
  font-style: normal;
  font-size: 10px;
  font-weight: 800;
}
.r .td-tag i,
.td-wk.r .td-tag i {
  background: var(--cor);
}

/* ── hero ── */
.td-hero {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr) minmax(0, 1fr);
  align-items: center;
  min-height: 100vh;
  padding: 100px clamp(16px, 3vw, 40px) 60px;
}
.td-half {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.td-half::before {
  content: '';
  position: absolute;
  inset: -20% -30%;
  z-index: 0;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--vio) 30%, transparent), transparent);
  filter: blur(20px);
}
.td-half.r::before {
  background: radial-gradient(closest-side, color-mix(in srgb, var(--cor) 30%, transparent), transparent);
}
.td-half > * {
  position: relative;
  z-index: 1;
}
.td-half.l > :last-child {
  transform: rotate(-4deg);
}
.td-half.r > :last-child {
  transform: rotate(4deg);
}
.td-scr {
  padding: 8px 8px 0;
}
.td-scr :deep(.ap-today) {
  padding: 16px 14px;
  border-radius: 24px;
}
.td-mid {
  position: relative;
  z-index: 2;
  padding: 0 clamp(8px, 2vw, 30px);
  text-align: center;
}
h1 {
  margin: 18px 0 22px;
  font-size: clamp(52px, 6.4vw, 100px);
}
.td-lede {
  max-width: 480px;
  margin: 0 auto;
  font-size: 16px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.td-cta {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
  margin-top: 28px;
}
.td-kudo {
  padding: 12px 20px;
  border-radius: 99px;
  border: 1px solid #332d38;
  font-size: 14px;
  color: var(--ap-ink2);
}
.td-seam {
  position: absolute;
  inset: -120px -10%;
  z-index: -1;
  pointer-events: none;
}
.hop {
  position: absolute;
  color: var(--cor);
  animation: td-hop-r 2.2s cubic-bezier(0.3, 0.1, 0.3, 1) forwards;
}
.hop.r {
  left: 0;
}
.hop.l {
  right: 0;
  color: var(--vio);
  animation-name: td-hop-l;
}
@keyframes td-hop-r {
  0% {
    opacity: 0;
    transform: translate(0, 0) scale(0.6);
  }
  20% {
    opacity: 1;
  }
  50% {
    transform: translate(clamp(120px, 20vw, 300px), -40px) scale(1.1);
  }
  100% {
    opacity: 0;
    transform: translate(clamp(260px, 40vw, 600px), 0) scale(0.8);
  }
}
@keyframes td-hop-l {
  0% {
    opacity: 0;
    transform: translate(0, 0) scale(0.6);
  }
  20% {
    opacity: 1;
  }
  50% {
    transform: translate(calc(-1 * clamp(120px, 20vw, 300px)), -40px) scale(1.1);
  }
  100% {
    opacity: 0;
    transform: translate(calc(-1 * clamp(260px, 40vw, 600px)), 0) scale(0.8);
  }
}

/* ── sections ── */
.td-sec {
  max-width: 1240px;
  margin: 0 auto;
  padding: 130px clamp(16px, 4vw, 48px) 0;
}
.td-head {
  max-width: 660px;
}
.td-head.c {
  margin: 0 auto;
  text-align: center;
}
h2 {
  margin: 12px 0 18px;
  font-size: clamp(40px, 5vw, 72px);
}
.td-head > p:last-child,
.td-head > p:nth-child(3) {
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.td-share-g {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 460px) minmax(0, 1fr);
  align-items: center;
  gap: 30px;
  margin-top: 50px;
}
.td-pace {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.td-pace.l {
  align-items: flex-end;
  text-align: right;
}
.td-pace small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.td-pace b {
  font-family: var(--serif);
  font-weight: 400;
  font-size: clamp(44px, 5vw, 76px);
  line-height: 1;
  color: var(--vio);
}
.td-pace.r b {
  color: var(--cor);
}
.td-pace span {
  font-size: 13px;
  color: var(--ap-mute);
}
.td-weeks {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 22px;
  margin-top: 40px;
}
.td-wk {
  padding: 20px;
  border-radius: 24px;
  border: 1px solid #2a2530;
  background: linear-gradient(170deg, color-mix(in srgb, var(--vio) 10%, #16131a), #16131a 50%);
}
.td-wk.r {
  background: linear-gradient(170deg, color-mix(in srgb, var(--cor) 10%, #16131a), #16131a 50%);
}
.td-wk .td-tag {
  font-family: var(--serif);
  font-style: italic;
  font-size: 18px;
}
.td-feed {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 420px);
  gap: 50px;
  align-items: start;
}
.td-priv {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
  margin-top: 28px;
}
.td-priv small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-pos);
}
.td-priv .never small {
  color: var(--cor);
}
.td-priv ul {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}
.td-priv li {
  display: flex;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px solid #241f29;
  font-size: 14px;
  color: var(--ap-ink2);
}
.td-priv li i {
  width: 14px;
  font-style: normal;
  color: var(--ap-pos);
}
.td-priv .never li i {
  color: var(--cor);
}
.td-solo {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
  margin-top: 40px;
}
.td-ring {
  display: grid;
  place-items: center;
  padding: 20px;
  border-radius: 22px;
  border: 1px solid var(--ap-line);
  background: var(--ap-card);
}

.td-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 28px;
  padding: 170px 16px 140px;
  text-align: center;
}
.td-end h2 {
  font-size: clamp(60px, 9vw, 130px);
}
.td-invite {
  width: min(520px, 100%);
  padding: 20px;
  border-radius: 22px;
  border: 1px solid #2a2530;
  background: #16131a;
  text-align: left;
}
.td-invite small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.td-invite .row {
  display: flex;
  gap: 8px;
  margin: 10px 0;
}
.td-invite code {
  flex: 1;
  min-width: 0;
  padding: 10px 14px;
  border-radius: 12px;
  background: #0f0d12;
  border: 1px solid #2a2530;
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.td-invite button {
  padding: 0 18px;
  border-radius: 12px;
  background: var(--ap-ink);
  color: #0f0d12;
  font-size: 13px;
  font-weight: 600;
  transition: background 0.3s;
}
.td-invite button.ok {
  background: var(--ap-pos);
  color: #fff;
}
.td-invite p {
  margin: 0;
  font-size: 13px;
  color: var(--ap-mute);
}
.td-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid #241f29;
  font-size: 12px;
  color: var(--ap-mute);
}
.td-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 1100px) {
  .td-hero {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 40px 20px;
  }
  .td-mid {
    grid-column: 1 / -1;
    grid-row: 1;
  }
  .td-share-g {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .td-share-g > :nth-child(2) {
    grid-column: 1 / -1;
    grid-row: 1;
  }
  .td-pace.l {
    align-items: flex-start;
    text-align: left;
  }
  .td-weeks,
  .td-feed {
    grid-template-columns: minmax(0, 1fr);
  }
  .td-solo {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .td-ring {
    grid-column: 1 / -1;
  }
}
@media (max-width: 640px) {
  .td-bar nav a:not(.td-btn) {
    display: none;
  }
  .td-hero {
    grid-template-columns: minmax(0, 1fr);
  }
  .td-half.r {
    display: none;
  }
  .td-solo,
  .td-priv {
    grid-template-columns: minmax(0, 1fr);
  }
  .td-sec {
    padding-top: 96px;
  }
}
</style>
