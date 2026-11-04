<script setup lang="ts">
/**
 * The app's Today card (Plan page): today's session with its structure and
 * the "Ready for it?" vitals beside it. `strained` swaps both, the way a
 * low-recovery morning does once the athlete accepts the coach's change.
 */
import type { DemoMode } from '~/utils/landing-demo'
import { READINESS, todaySession } from '~/utils/landing-app'

const props = withDefaults(defineProps<{ mode?: DemoMode; strained?: boolean; stack?: boolean; vitals?: boolean }>(), {
  mode: 'tri',
  strained: false,
  stack: false,
  vitals: true,
})
const s = computed(() => todaySession(props.mode, props.strained))
const r = computed(() => READINESS[props.strained ? 'strained' : 'rested'])
const hm = (m: number) => `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`
</script>

<template>
  <div class="ap-today" :class="{ stack: stack || !vitals }">
    <div class="ap-today-main">
      <div class="ap-today-head">
        <b>Today</b><span>Tuesday</span><em>{{ hm(s.min) }}</em>
      </div>
      <Transition name="ap-swap" mode="out-in">
        <div :key="s.title" class="ap-sess" :style="{ '--sc': `var(--ap-${s.sport})` }">
          <div class="ap-sess-meta">
            <span class="sp">{{ s.sport }}</span><span>{{ hm(s.min) }}</span><span v-if="s.key" class="key">● key</span>
            <span v-if="strained" class="swap">swapped · you approved</span>
          </div>
          <h4>{{ s.title }}</h4>
          <p>{{ s.note }}</p>
          <LandingAppStructure :steps="s.steps" :height="38" />
          <span class="ap-watch"><svg viewBox="0 0 24 24"><rect x="7" y="6" width="10" height="12" rx="3" /><path d="M9 6V3h6v3M9 18v3h6v-3" /></svg>Send to watch</span>
        </div>
      </Transition>
    </div>
    <div v-if="vitals" class="ap-ready">
      <div class="ap-ready-head">
        <span>Ready for it?</span><span class="dir" :class="r.tone"><i />{{ r.directive }}</span>
      </div>
      <div v-for="v in r.vitals" :key="v.label" class="ap-vital">
        <div class="row"><span>{{ v.label }}</span><b>{{ v.value }}<small v-if="v.unit">{{ v.unit }}</small></b></div>
        <div class="bar">
          <span v-if="v.band" class="band" :style="{ left: `${v.band[0] * 100}%`, width: `${(v.band[1] - v.band[0]) * 100}%` }" />
          <span v-if="v.band" class="tick" :style="{ left: `${v.pos * 100}%` }" />
          <span v-else class="fill" :style="{ width: `${v.pos * 100}%` }" />
        </div>
        <small class="note">{{ v.note }}</small>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ap-today {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 28px;
  padding: 22px 24px;
  background: var(--ap-card);
  color: var(--ap-ink);
  border: 1px solid var(--ap-line);
  border-radius: 22px;
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.ap-today.stack {
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
}
.ap-today-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 14px;
}
.ap-today-head b {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 26px;
  letter-spacing: -0.02em;
  color: var(--ap-accent);
}
.ap-today-head span,
.ap-today-head em {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  color: var(--ap-mute);
  font-style: normal;
}
.ap-today-head em {
  margin-left: auto;
}
.ap-sess {
  border-left: 3px solid var(--sc);
  padding-left: 14px;
}
.ap-sess-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ap-sess-meta .sp {
  color: var(--sc);
  font-weight: 600;
}
.ap-sess-meta .key {
  color: var(--ap-ink);
}
.ap-sess-meta .swap {
  padding: 2px 8px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--ap-warn) 16%, transparent);
  color: var(--ap-warn);
  letter-spacing: 0.04em;
}
.ap-sess h4 {
  margin: 6px 0 6px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 21px;
  letter-spacing: -0.02em;
  line-height: 1.15;
}
.ap-sess p {
  margin: 0 0 14px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--ap-ink2);
}
.ap-watch {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-top: 14px;
  padding: 8px 14px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: var(--ap-bg);
  font-size: 12px;
  font-weight: 600;
}
.ap-watch svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
}
.ap-ready {
  border-left: 1px solid var(--ap-line);
  padding-left: 24px;
}
.stack .ap-ready {
  border-left: 0;
  padding-left: 0;
  border-top: 1px solid var(--ap-line);
  padding-top: 18px;
}
.ap-ready-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.dir {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: color 0.4s;
}
.dir i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.dir.pos {
  color: var(--ap-pos);
}
.dir.warn {
  color: var(--ap-warn);
}
.ap-vital {
  margin-bottom: 12px;
}
.ap-vital .row {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
}
.ap-vital b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 16px;
}
.ap-vital b small {
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  font-size: 10px;
  color: var(--ap-mute);
  margin-left: 2px;
}
.bar {
  position: relative;
  height: 5px;
  margin: 5px 0 4px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--ap-line) 70%, transparent);
  overflow: hidden;
}
.bar .band {
  position: absolute;
  top: 0;
  bottom: 0;
  background: color-mix(in srgb, var(--ap-pos) 45%, transparent);
}
.bar .tick {
  position: absolute;
  top: -1px;
  width: 2px;
  height: 7px;
  background: var(--ap-ink);
  transition: left 0.9s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.bar .fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--ap-mute);
  transition: width 0.9s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.note {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  color: var(--ap-mute);
}
.ap-swap-enter-active,
.ap-swap-leave-active {
  transition:
    opacity 0.35s,
    transform 0.35s;
}
.ap-swap-enter-from {
  opacity: 0;
  transform: translateY(10px);
}
.ap-swap-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}
@media (max-width: 640px) {
  .ap-today {
    grid-template-columns: minmax(0, 1fr);
    padding: 18px;
    gap: 18px;
  }
  .ap-ready {
    border-left: 0;
    padding-left: 0;
    border-top: 1px solid var(--ap-line);
    padding-top: 16px;
  }
}
</style>
