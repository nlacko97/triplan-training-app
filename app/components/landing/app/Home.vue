<script setup lang="ts">
/**
 * The app's Home screen (mobile): greeting, today's sessions with readiness,
 * the "For you" inbox and this week's progress. `phase` walks it through a day.
 */
import { SPORT_ICON } from '~/utils/sport'
import { READINESS, todaySession } from '~/utils/landing-app'
import type { DemoMode } from '~/utils/landing-demo'

const props = withDefaults(defineProps<{ mode?: DemoMode; phase?: 'morning' | 'done' | 'evening'; strained?: boolean }>(), {
  mode: 'tri',
  phase: 'morning',
  strained: false,
})
const s = computed(() => todaySession(props.mode, props.strained))
const r = computed(() => READINESS[props.strained ? 'strained' : 'rested'])
const greet = computed(() => (props.phase === 'morning' ? 'Good morning' : props.phase === 'done' ? 'Good afternoon' : 'Good evening'))
const hm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
const advice = computed(() => (props.strained ? 'Recovery is lagging. Today goes easy.' : 'Recovered and ready. Execute the plan as written.'))
const inbox = computed(() =>
  props.phase === 'morning'
    ? [{ icon: 'M6 4h12v16H6zM9 9h6M9 13h6', title: 'Next week’s draft is ready', sub: '9 sessions · 13.4 h. Review it on the Plan page.' }]
    : [
        { icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 10h.01M15 10h.01M8.5 15a4 4 0 0 0 7 0', title: `How did ${s.value.title} feel?`, sub: 'Rate the effort so your coach can read it.' },
        { icon: 'M6 4h12v16H6zM9 9h6M9 13h6', title: 'Next week’s draft is ready', sub: '9 sessions · 13.4 h.' },
      ],
)
const done = computed(() => props.phase !== 'morning')
</script>

<template>
  <div class="ap-home">
    <p class="k">Tuesday, November 3</p>
    <h3>{{ greet }}</h3>
    <p class="race"><i />142 days to your A-race</p>
    <div class="card">
      <div class="row1"><span class="k">Today · wk 2 · base</span><span class="pill" :class="r.tone"><i />{{ r.score }} {{ r.label }}</span></div>
      <p class="big">1 session · {{ hm(s.min) }}</p>
      <p class="adv">{{ advice }}</p>
      <Transition name="ap-hs" mode="out-in">
        <div :key="s.title" class="sess">
          <span class="ic" :style="{ color: `var(--ap-${s.sport})`, background: `color-mix(in srgb, var(--ap-${s.sport}) 16%, transparent)` }">
            <svg viewBox="0 0 24 24"><path :d="SPORT_ICON[s.sport]" /></svg>
          </span>
          <div class="st"><b>{{ s.title }}</b><small>PM · {{ hm(s.min) }} · <em :class="{ ok: done }">{{ done ? 'Synced' : 'On your watch' }}</em></small></div>
          <span class="chk" :class="{ on: done }">✓</span>
        </div>
      </Transition>
    </div>
    <p class="k sec">For you</p>
    <TransitionGroup name="ap-hs" tag="div" class="card inbox">
      <div v-for="it in inbox" :key="it.title" class="it">
        <span class="ic2"><svg viewBox="0 0 24 24"><path :d="it.icon" /></svg></span>
        <div><b>{{ it.title }}</b><small>{{ it.sub }}</small></div>
        <span class="chev">›</span>
      </div>
    </TransitionGroup>
    <div class="card wk">
      <div class="row1"><span class="k">This week</span><span class="k">wk 2 · base ›</span></div>
      <p class="big">{{ done ? '4.2' : '3.2' }}<small> of 13.4 h</small></p>
      <i class="bar"><em :style="{ width: done ? '31%' : '24%' }" /></i>
    </div>
  </div>
</template>

<style scoped>
.ap-home {
  padding: 8px 16px 90px;
  font-size: 12px;
}
.k {
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
h3 {
  margin: 4px 0 6px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 26px;
  letter-spacing: -0.02em;
  line-height: 1;
}
.race {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 12px;
  font-size: 11px;
  color: var(--ap-ink2);
}
.race i {
  width: 8px;
  height: 10px;
  background: var(--ap-accent);
  clip-path: polygon(0 0, 100% 25%, 0 50%);
}
.card {
  padding: 13px;
  margin-bottom: 10px;
  border-radius: 18px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.row1 {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-size: 10px;
  font-weight: 600;
  transition: color 0.4s;
}
.pill i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.pill.pos {
  color: var(--ap-pos);
}
.pill.warn {
  color: var(--ap-warn);
}
.big {
  margin: 8px 0 2px;
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 20px;
}
.big small {
  font-family: 'Sora', sans-serif;
  font-weight: 400;
  font-size: 11px;
  color: var(--ap-mute);
}
.adv {
  margin: 0 0 10px;
  font-size: 11px;
  color: var(--ap-ink2);
}
.sess,
.it {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--ap-line);
}
.ic,
.ic2 {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
}
.ic2 {
  background: color-mix(in srgb, var(--ap-accent) 14%, transparent);
  color: var(--ap-accent);
}
.ic svg,
.ic2 svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.st b,
.it b {
  display: block;
  font-size: 12.5px;
  line-height: 1.25;
}
.st small,
.it small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  color: var(--ap-mute);
}
.st em {
  font-style: normal;
}
.st em.ok {
  color: var(--ap-pos);
}
.chk {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 1.5px solid var(--ap-line);
  color: transparent;
  transition: all 0.4s;
}
.chk.on {
  background: var(--ap-pos);
  border-color: var(--ap-pos);
  color: #fff;
}
.sec {
  margin: 14px 2px 6px;
}
.inbox {
  padding-top: 3px;
}
.inbox .it:first-child {
  border-top: 0;
}
.it {
  padding-bottom: 6px;
}
.chev {
  color: var(--ap-mute);
  font-size: 18px;
}
.bar {
  display: block;
  height: 5px;
  margin-top: 8px;
  border-radius: 3px;
  background: var(--ap-line);
  overflow: hidden;
}
.bar em {
  display: block;
  height: 100%;
  background: var(--ap-ink);
  transition: width 0.8s;
}
.ap-hs-enter-active,
.ap-hs-leave-active {
  transition:
    opacity 0.35s,
    transform 0.35s;
}
.ap-hs-enter-from,
.ap-hs-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
