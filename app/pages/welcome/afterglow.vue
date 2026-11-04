<script setup lang="ts">
/**
 * Landing design "Afterglow" (Taper's precision in the app's dark UI). An
 * instrument page: a session replays itself against its plan, the week is
 * shown as a diff with the rule checks the planner actually runs, and the
 * morning check reads like a spec sheet. Only the app's own fonts.
 */
import { DEMO_DAYS, DEMO_EVENTS, placeWeek, weekMinutes, type DemoEvent } from '~/utils/landing-demo'
import { APP_DARK, SESSION, SESSION_LAPS } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({ title: 'Afterglow · Every rep, read back' })

/* replay: the telemetry head drives the plan strip and the rep readouts */
const at = ref(0)
const replaySteps = [{ min: 15, z: 2 }, { min: 12, z: 4 }, { min: 3, z: 1 }, { min: 12, z: 4 }, { min: 3, z: 1 }, { min: 12, z: 4 }, { min: 3, z: 1 }, { min: 10, z: 1 }]
const progress = computed(() => (SESSION[at.value]?.t ?? 0) / SESSION[SESSION.length - 1]!.t)
const reps = SESSION_LAPS.filter((l) => l.rep)
const nowT = computed(() => SESSION[at.value]?.t ?? 0)

/* week diff + rule checks */
const event = ref<DemoEvent['key']>('lowhrv')
const sessions = computed(() => placeWeek('tri', event.value))
const base = placeWeek('tri', 'planned')
const checks = computed(() => {
  const live = sessions.value.filter((s) => !s.dropped)
  const hard = [...new Set(live.filter((s) => s.intensity === 'hard').map((s) => s.d))].sort()
  const apart = hard.every((d, i) => i === 0 || d - hard[i - 1]! > 1)
  const vol = Math.round((weekMinutes(sessions.value) / weekMinutes(base) - 1) * 100)
  const moved = sessions.value.filter((s) => s.changed && !s.dropped).length
  const dropped = sessions.value.filter((s) => s.dropped).length
  const long = live.some((s) => s.min >= 180)
  return [
    { ok: apart, text: `hard days apart · ${hard.map((d) => DEMO_DAYS[d]).join(' · ') || 'none'}` },
    { ok: long, text: 'long session kept' },
    { ok: true, text: `volume ${vol > 0 ? '+' : vol < 0 ? '−' : '±'}${Math.abs(vol)}%` },
    { ok: true, text: `${moved} changed · ${dropped} dropped` },
  ]
})
const evLabel = computed(() => DEMO_EVENTS.find((e) => e.key === event.value)!)

/* morning check */
const strained = ref(true)
</script>

<template>
  <div class="ag" :style="APP_DARK">
    <header class="ag-bar">
      <NuxtLink to="/welcome" class="ag-logo">AFTER<span>GLOW</span></NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="ag-btn ag-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="ag-hero">
      <p class="ag-k"><i />Replay · Threshold 3×12′ · indoor · 1:10:00</p>
      <h1>Every rep.<br /><span>Read back.</span></h1>
      <div class="ag-hero-row">
        <p class="ag-lede">An AI coach that reads every session the way a good coach would: finds the reps, holds them against the plan, and tells you what it means for tomorrow.</p>
        <NuxtLink to="/register" class="ag-btn">Request access →</NuxtLink>
      </div>

      <div class="ag-replay">
        <LandingAppTelemetry v-model:at="at" glow class="ag-tel" />
        <div class="ag-plan">
          <div class="ag-plan-h"><span>Plan</span><span>3 × 12′ @ 230–240 W</span></div>
          <LandingAppStructure :steps="replaySteps" :height="34" :progress="progress" />
          <div class="ag-reps">
            <div v-for="(r, i) in reps" :key="r.name" class="ag-rep" :class="{ done: nowT >= r.to, live: nowT >= r.from && nowT < r.to }">
              <small>Rep {{ i + 1 }}</small>
              <b>{{ nowT >= r.from ? `${r.watts} W` : '—' }}</b>
              <span>{{ nowT >= r.to ? (r.watts >= 230 && r.watts <= 240 ? 'in range ✓' : 'off target') : nowT >= r.from ? 'running' : 'planned' }}</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="ag-sec">
      <div class="ag-sec-h">
        <p class="ag-n">02</p>
        <h2>The week,<br /><span>as a diff.</span></h2>
        <p class="ag-body">When life lands on the calendar, the coach writes a new draft and checks it against the same rules the plan was built with. Dashed boxes show where sessions were. Nothing moves until you accept.</p>
      </div>
      <div class="ag-tabs" role="tablist">
        <button v-for="e in DEMO_EVENTS.slice(1)" :key="e.key" role="tab" :aria-selected="event === e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
      </div>
      <div class="ag-diff">
        <LandingAppWeek :event="event" ghosts class="ag-board" />
        <div :key="event" class="ag-log">
          <p class="cmd"><span>$</span> coach replan</p>
          <p class="in">{{ evLabel.trigger }}</p>
          <p v-for="(c, i) in checks" :key="c.text" class="chk" :class="{ bad: !c.ok }" :style="{ animationDelay: `${0.5 + i * 0.35}s` }">
            <b>{{ c.ok ? '✓' : '✗' }}</b>{{ c.text }}
          </p>
          <p class="out" :style="{ animationDelay: `${0.6 + checks.length * 0.35}s` }">→ draft saved · waiting for you</p>
        </div>
      </div>
    </section>

    <section class="ag-sec">
      <div class="ag-sec-h">
        <p class="ag-n">03</p>
        <h2>The morning<br /><span>check.</span></h2>
        <p class="ag-body">HRV against your own 60-day normal, sleep, resting heart rate and Body Battery from your watch. If they say no, today’s session softens, and the hard work waits for a better day.</p>
      </div>
      <div class="ag-tabs">
        <button :class="{ on: !strained }" @click="strained = false">Slept 7h52</button>
        <button :class="{ on: strained }" @click="strained = true">Slept 5h41</button>
      </div>
      <div class="ag-morning">
        <LandingAppToday :strained="strained" />
        <LandingReveal v-slot="{ shown }" :fx="false"><LandingAppHrv :show="shown" :height="120" /></LandingReveal>
      </div>
    </section>

    <section class="ag-sec">
      <div class="ag-sec-h">
        <p class="ag-n">04</p>
        <h2>Spec<span>sheet.</span></h2>
      </div>
      <dl class="ag-spec">
        <div><dt>Sports</dt><dd>Swim, bike, run, strength. Built for triathlon; runners and cyclists welcome.</dd></div>
        <div><dt>Data in</dt><dd>Garmin (direct) or intervals.icu. Activities, streams, HRV, sleep, Body Battery.</dd></div>
        <div><dt>Data out</dt><dd>Structured workouts to your Garmin, with watts, pace or heart-rate targets.</dd></div>
        <div><dt>Coach</dt><dd>Chat that reads your real numbers, drafts weeks, and keeps a notebook of what it learns about you.</dd></div>
        <div><dt>Control</dt><dd>Every change is a draft. Export or delete all your data from Settings.</dd></div>
        <div><dt>Price</dt><dd>Free during the beta. Invite only for now.</dd></div>
      </dl>
    </section>

    <section class="ag-end">
      <h2>Train.<br /><span>Then read it back.</span></h2>
      <NuxtLink to="/register" class="ag-btn">Request access →</NuxtLink>
    </section>

    <footer class="ag-foot">
      <span>Afterglow · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.ag {
  --sig: #ff5442;
  min-height: 100vh;
  background:
    linear-gradient(rgba(255, 255, 255, 0.025) 1px, transparent 1px) 0 0 / 100% 48px,
    linear-gradient(90deg, rgba(255, 255, 255, 0.025) 1px, transparent 1px) 0 0 / 48px 100%,
    #0a0a09;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.ag-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.ag-logo {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 78;
  font-weight: 900;
  font-size: 24px;
  letter-spacing: 0.02em;
}
.ag-logo span {
  color: var(--sig);
  text-shadow: 0 0 18px var(--sig);
}
.ag-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.ag-btn {
  display: inline-flex;
  padding: 13px 22px;
  border-radius: 99px;
  background: var(--sig);
  color: #fff;
  font-weight: 600;
  font-size: 15px;
  white-space: nowrap;
  box-shadow: 0 0 0 0 var(--sig);
  transition: box-shadow 0.3s;
}
.ag-btn:hover {
  box-shadow: 0 0 40px -6px var(--sig);
}
.ag-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.ag-k,
.ag-n {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ag-k {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ag-k i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--sig);
  box-shadow: 0 0 12px var(--sig);
  animation: ag-blink 1.4s infinite;
}
@keyframes ag-blink {
  50% {
    opacity: 0.25;
  }
}
h1,
h2 {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 78;
  font-weight: 900;
  letter-spacing: -0.035em;
  line-height: 0.86;
  text-transform: uppercase;
}
h1 span,
h2 span {
  color: transparent;
  -webkit-text-stroke: 1.5px var(--ap-ink);
}
h1 {
  margin: 18px 0 26px;
  font-size: clamp(64px, 12vw, 190px);
}
h2 {
  margin: 8px 0 18px;
  font-size: clamp(48px, 7vw, 108px);
}
.ag-hero {
  padding: 40px clamp(16px, 4vw, 48px) 0;
  max-width: 1360px;
  margin: 0 auto;
}
.ag-hero-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px 40px;
}
.ag-lede {
  max-width: 560px;
  margin: 0;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.ag-replay {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 18px;
  margin-top: 48px;
}
.ag-tel {
  box-shadow: 0 0 120px -50px var(--sig);
}
.ag-plan {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px 22px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.ag-plan-h {
  display: flex;
  justify-content: space-between;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ag-plan-h span:last-child {
  color: var(--ap-ink);
}
.ag-reps {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ag-rep {
  display: grid;
  grid-template-columns: 56px 1fr auto;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--ap-line);
  transition: all 0.4s;
}
.ag-rep small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ag-rep b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 20px;
  font-variant-numeric: tabular-nums;
}
.ag-rep span {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  color: var(--ap-mute);
}
.ag-rep.live {
  border-color: var(--sig);
  box-shadow: 0 0 24px -8px var(--sig);
}
.ag-rep.done span {
  color: var(--ap-pos);
}
.ag-sec {
  max-width: 1360px;
  margin: 0 auto;
  padding: 140px clamp(16px, 4vw, 48px) 0;
}
.ag-sec-h {
  display: grid;
  grid-template-columns: 80px minmax(0, 1fr) minmax(0, 1fr);
  gap: 20px;
  align-items: end;
}
.ag-n {
  align-self: start;
  margin-top: 18px;
  color: var(--sig);
}
.ag-body {
  max-width: 480px;
  margin: 0 0 18px;
  font-size: 15px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.ag-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0;
  margin: 26px 0 18px;
  border: 1px solid var(--ap-line);
  border-radius: 12px;
  width: max-content;
  max-width: 100%;
  overflow: hidden;
}
.ag-tabs button {
  padding: 10px 18px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ap-mute);
  border-right: 1px solid var(--ap-line);
  transition: all 0.3s;
}
.ag-tabs button:last-child {
  border-right: 0;
}
.ag-tabs button.on {
  background: var(--ap-ink);
  color: #0a0a09;
}
.ag-diff {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 330px;
  gap: 18px;
}
.ag-board {
  --ap-hi: var(--sig);
}
.ag-board :deep(.ap-wk-s.changed) {
  box-shadow:
    0 0 0 1.5px var(--sig),
    0 0 20px -4px var(--sig);
}
.ag-log {
  padding: 18px 20px;
  border-radius: 16px;
  background: #050505;
  border: 1px solid var(--ap-line);
  font-family: 'JetBrains Mono', monospace;
  font-size: 12.5px;
  line-height: 1.5;
}
.ag-log p {
  margin: 0 0 10px;
}
.ag-log .cmd span {
  color: var(--sig);
  margin-right: 6px;
}
.ag-log .in {
  color: var(--ap-mute);
  font-style: italic;
}
.ag-log .chk,
.ag-log .out {
  animation: ag-type 0.4s both;
}
.ag-log .chk b {
  display: inline-block;
  width: 20px;
  color: var(--ap-pos);
}
.ag-log .chk.bad b {
  color: var(--ap-accent);
}
.ag-log .out {
  margin-top: 14px;
  color: var(--sig);
}
@keyframes ag-type {
  from {
    opacity: 0;
    clip-path: inset(0 100% 0 0);
  }
  to {
    opacity: 1;
    clip-path: inset(0 0 0 0);
  }
}
.ag-morning {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}
.ag-spec {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin: 30px 0 0;
  border-top: 1px solid var(--ap-line);
}
.ag-spec div {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr);
  gap: 16px;
  padding: 20px 0;
  border-bottom: 1px solid var(--ap-line);
}
.ag-spec div:nth-child(odd) {
  padding-right: 30px;
}
.ag-spec dt {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--sig);
}
.ag-spec dd {
  margin: 0;
  font-size: 15px;
  line-height: 1.55;
  color: var(--ap-ink2);
}
.ag-end {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  max-width: 1360px;
  margin: 0 auto;
  padding: 160px clamp(16px, 4vw, 48px) 120px;
}
.ag-end h2 {
  margin-bottom: 30px;
}
.ag-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid var(--ap-line);
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--ap-mute);
}
.ag-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 1000px) {
  .ag-replay,
  .ag-diff,
  .ag-morning {
    grid-template-columns: minmax(0, 1fr);
  }
  .ag-sec-h {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }
  .ag-n {
    margin: 0;
  }
  .ag-spec {
    grid-template-columns: minmax(0, 1fr);
  }
  .ag-spec div:nth-child(odd) {
    padding-right: 0;
  }
}
@media (max-width: 560px) {
  .ag-bar nav a:first-child {
    display: none;
  }
  .ag-sec {
    padding-top: 100px;
  }
  .ag-spec div {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
  h1 span,
  h2 span {
    -webkit-text-stroke-width: 1px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ag-log .chk,
  .ag-log .out,
  .ag-k i {
    animation: none;
  }
}
</style>
