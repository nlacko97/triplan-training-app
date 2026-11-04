<script setup lang="ts">
/**
 * Landing design "Gravity". The week has physics: each day is a basin,
 * sessions are the app's chips resting in them. Blocked days rise into hills
 * and their sessions hop to where there's room. Drag a session yourself: a
 * hard one dropped next to another hard day bounces back with the same
 * message the app's week board shows (`shared/planRules.ts`).
 */
import { DEMO_DAYS, DEMO_EVENTS, placeWeek, type DemoEvent } from '~/utils/landing-demo'
import { APP_DARK, RECORDS, fmtMin } from '~/utils/landing-app'
import { SPORT_ICON } from '~/utils/sport'

definePageMeta({ layout: false })
useHead({
  title: 'Gravity · Hard days repel',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Anybody:wdth,wght@50..150,300..900&display=swap' },
  ],
})

const event = ref<DemoEvent['key']>('planned')
const custom = ref<Record<string, { d: number; s: number }>>({})
watch(event, () => (custom.value = {}))
const blocked = computed(() => DEMO_EVENTS.find((e) => e.key === event.value)!.blocked)
const sessions = computed(() =>
  placeWeek('tri', event.value).map((s) => ({ ...s, ...(custom.value[s.id] ?? {}) })),
)
const toast = ref<{ text: string; bad: boolean } | null>(null)
let toastT: ReturnType<typeof setTimeout> | undefined
function say(text: string, bad: boolean) {
  toast.value = { text, bad }
  clearTimeout(toastT)
  toastT = setTimeout(() => (toast.value = null), 2600)
}

/* ── the landscape + physics ── */
const board = ref<HTMLElement | null>(null)
const W = ref(1200)
const H = 290
const small = computed(() => W.value < 640)
const dayW = computed(() => W.value / 7)
const chip = computed(() => (small.value ? { w: 40, h: 40 } : { w: Math.min(124, dayW.value - 16), h: 48 }))
const BASE = 160
const depth = Array.from({ length: 7 }, () => 70)
const bodies = new Map<string, { x: number; y: number; vx: number; vy: number; tx: number; ty: number; drag: boolean }>()
const els = new Map<string, HTMLElement>()
const path = ref<SVGPathElement | null>(null)
const glow = ref<SVGPathElement | null>(null)
const shaking = ref<string | null>(null)

function target(d: number, s: number) {
  const cx = (d + 0.5) * dayW.value
  const bottom = BASE + depth[d]! * 0.92
  return { x: cx - chip.value.w / 2, y: bottom - chip.value.h * (s + 1) - 6 * s - 4 }
}
function landscape() {
  const w = dayW.value
  const q = w * 0.28
  let d = `M0 ${BASE}`
  for (let i = 0; i < 7; i++) {
    const x0 = i * w
    const xc = x0 + w / 2
    const x1 = x0 + w
    const yc = BASE + depth[i]!
    d += ` C${x0 + q} ${BASE} ${xc - q} ${yc} ${xc} ${yc} C${xc + q} ${yc} ${x1 - q} ${BASE} ${x1} ${BASE}`
  }
  return d
}
let raf = 0
let reduce = false
function frame() {
  for (let i = 0; i < 7; i++) depth[i]! += ((blocked.value.includes(i) ? -34 : 70) - depth[i]!) * 0.06
  const d = landscape()
  path.value?.setAttribute('d', `${d} L${W.value} ${H} L0 ${H} Z`)
  glow.value?.setAttribute('d', d)
  for (const s of sessions.value) {
    const b = bodies.get(s.id)
    const el = els.get(s.id)
    if (!b || !el) continue
    if (!b.drag) {
      const t = target(s.d, s.s)
      if (Math.abs(t.x - b.tx) > 2) b.vy -= Math.min(26, Math.sqrt(Math.abs(t.x - b.tx)) * 1.4)
      b.tx = t.x
      b.ty = t.y
      b.vx += (b.tx - b.x) * 0.045
      b.vy += (b.ty - b.y) * 0.045 + 0.5
      b.vx *= 0.82
      b.vy *= 0.82
      b.x += b.vx
      b.y += b.vy
      if (reduce) {
        b.x = b.tx
        b.y = b.ty
      }
    }
    el.style.transform = `translate(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px)`
  }
  raf = requestAnimationFrame(frame)
}
function bind(id: string, el: unknown) {
  if (!(el instanceof HTMLElement)) return
  els.set(id, el)
  if (!bodies.has(id)) {
    const s = sessions.value.find((x) => x.id === id)!
    const t = target(s.d, s.s)
    bodies.set(id, { x: t.x, y: t.y - 300 - Math.random() * 200, vx: 0, vy: 0, tx: t.x, ty: t.y, drag: false })
  }
}

/* ── drag a session: the week board's rules decide ── */
let dragId: string | null = null
let grab = { x: 0, y: 0 }
function down(e: PointerEvent, id: string) {
  const s = sessions.value.find((x) => x.id === id)!
  if (s.dropped) return
  dragId = id
  const b = bodies.get(id)!
  const r = board.value!.getBoundingClientRect()
  grab = { x: e.clientX - r.left - b.x, y: e.clientY - r.top - b.y }
  b.drag = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!dragId) return
  const r = board.value!.getBoundingClientRect()
  const b = bodies.get(dragId)!
  b.x = e.clientX - r.left - grab.x
  b.y = e.clientY - r.top - grab.y
}
function up() {
  if (!dragId) return
  const id = dragId
  dragId = null
  const b = bodies.get(id)!
  b.drag = false
  const s = sessions.value.find((x) => x.id === id)!
  const day = Math.max(0, Math.min(6, Math.floor((b.x + chip.value.w / 2) / dayW.value)))
  if (day === s.d) return
  const live = sessions.value.filter((x) => !x.dropped && x.id !== id)
  const onDay = live.filter((x) => x.d === day)
  const hardOn = (d: number) => live.some((x) => x.d === d && x.intensity === 'hard')
  let why = ''
  if (blocked.value.includes(day)) why = `${DEMO_DAYS[day]} is blocked this week`
  else if (s.intensity === 'hard' && hardOn(day)) why = `2 hard sessions on ${DEMO_DAYS[day]}`
  else if (s.intensity === 'hard' && (hardOn(day - 1) || hardOn(day + 1))) why = `2nd hard day in a row next to ${DEMO_DAYS[hardOn(day - 1) ? day - 1 : day + 1]}`
  else if (onDay.length >= 2) why = `${DEMO_DAYS[day]} already has two sessions`
  if (why) {
    shaking.value = id
    setTimeout(() => (shaking.value = null), 500)
    b.vy -= 14
    say(why, true)
    return
  }
  custom.value = { ...custom.value, [id]: { d: day, s: onDay.length } }
  // close the gap the session left behind
  const left = live.filter((x) => x.d === s.d && x.s > s.s)
  for (const x of left) custom.value[x.id] = { d: x.d, s: x.s - 1 }
  say(`Moved to ${DEMO_DAYS[day]}`, false)
}

let ro: ResizeObserver | undefined
onMounted(() => {
  reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ro = new ResizeObserver(([e]) => (W.value = e?.contentRect.width ?? 1200))
  if (board.value) ro.observe(board.value)
  raf = requestAnimationFrame(frame)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  ro?.disconnect()
  clearTimeout(toastT)
})
</script>

<template>
  <div class="gv" :style="APP_DARK">
    <header class="gv-bar">
      <NuxtLink to="/welcome" class="gv-logo">GRAVITY</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="gv-btn gv-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="gv-hero">
      <div class="gv-copy">
        <h1>Hard days<br /><span>repel.</span></h1>
        <p class="gv-lede">Your week has physics. Two hard sessions push each other apart, recovery pulls everything toward easy, and when a day closes, sessions roll to where there’s room. An AI coach keeps the forces balanced.</p>
      </div>
      <div class="gv-ctl">
        <div class="gv-evs" role="group" aria-label="What happened">
          <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
        </div>
        <p class="gv-hint">Or drag a session. Try putting a hard one next to another.</p>
      </div>
      <div ref="board" class="gv-board" :class="{ small }" :style="{ height: `${H}px` }" @pointermove="move" @pointerup="up" @pointercancel="up">
        <svg class="gv-land" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="gvfill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stop-color="#8fd6ff" stop-opacity="0.16" />
              <stop offset="1" stop-color="#8fd6ff" stop-opacity="0" />
            </linearGradient>
          </defs>
          <path ref="path" fill="url(#gvfill)" />
          <path ref="glow" class="gv-line" />
        </svg>
        <span v-for="(d, i) in DEMO_DAYS" :key="d" class="gv-day" :class="{ blocked: blocked.includes(i) }" :style="{ left: `${(i + 0.5) * (100 / 7)}%` }">{{ d }}</span>
        <div
          v-for="s in sessions"
          :key="s.id"
          :ref="(el) => bind(s.id, el)"
          class="gv-chip"
          :class="{ hard: s.intensity === 'hard', dropped: s.dropped, changed: s.changed && !s.dropped, shake: shaking === s.id }"
          :style="{ width: `${chip.w}px`, height: `${chip.h}px`, '--sc': `var(--ap-${s.sport})` }"
          @pointerdown="down($event, s.id)"
        >
          <template v-if="!small">
            <span class="m"><b>{{ s.sport }}</b><i v-if="s.intensity === 'hard'" />{{ fmtMin(s.min) }}</span>
            <span class="t">{{ s.title }}</span>
          </template>
          <svg v-else viewBox="0 0 24 24"><path :d="SPORT_ICON[s.sport]" /></svg>
        </div>
        <Transition name="gv-t">
          <p v-if="toast" class="gv-toast" :class="{ bad: toast.bad }">{{ toast.text }}</p>
        </Transition>
      </div>
      <div class="gv-legend"><span><i class="h" />hard session, with its field</span><span><i class="b" />blocked day</span></div>
    </section>

    <section class="gv-sec">
      <LandingReveal class="gv-head">
        <p class="gv-k">The pull at the centre</p>
        <h2>Recovery<br /><span>bends the week.</span></h2>
        <p class="gv-body">HRV against your own normal, sleep, Body Battery, and the fatigue your training has built. When the pull gets strong, hard sessions slide later and easy ones move in.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="gv-pull">
        <div class="gv-mass">
          <div class="gv-orbits" aria-hidden="true"><i v-for="n in 3" :key="n" /></div>
          <LandingAppRing :strained="event === 'lowhrv'" :size="200" />
        </div>
        <LandingAppFitness :show="shown" />
      </LandingReveal>
    </section>

    <section class="gv-sec">
      <LandingReveal class="gv-head">
        <p class="gv-k">What falls into place</p>
        <h2>Then the<br /><span>records drop.</span></h2>
        <p class="gv-body">Bests are pulled from every power and pace stream, not just the summary, and kept per season and all-time.</p>
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" :fx="false" class="gv-recs">
        <LandingAppRecord v-for="(r, i) in RECORDS" :key="r.label" :rec="r" :show="shown" class="gv-rec" :class="{ in: shown }" :style="{ animationDelay: `${i * 0.12}s` }" />
      </LandingReveal>
    </section>

    <section class="gv-end">
      <h2>Feel the<br /><span>pull.</span></h2>
      <NuxtLink to="/register" class="gv-btn">Request access</NuxtLink>
      <p>Triathlon, running or cycling · Garmin or intervals.icu · free during the beta</p>
    </section>

    <footer class="gv-foot">
      <span>Gravity · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.gv {
  --wide: 'Anybody', 'Sora', sans-serif;
  --cy: #8fd6ff;
  min-height: 100vh;
  background: radial-gradient(90% 60% at 50% 0%, #10161d, #06070a 70%);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.gv-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.gv-logo {
  font-family: var(--wide);
  font-variation-settings: 'wdth' 150;
  font-weight: 800;
  font-size: 18px;
  letter-spacing: 0.08em;
}
.gv-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.gv-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: #06070a;
  font-weight: 600;
  font-size: 15px;
  transition: box-shadow 0.3s;
}
.gv-btn:hover {
  box-shadow: 0 0 40px -6px var(--cy);
}
.gv-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
h1,
h2 {
  font-family: var(--wide);
  font-variation-settings: 'wdth' 150;
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 0.92;
}
h1 span,
h2 span {
  font-weight: 300;
  color: var(--cy);
}
h1 {
  margin: 10px 0 18px;
  font-size: clamp(44px, 7.4vw, 120px);
}
h2 {
  margin: 12px 0 18px;
  font-size: clamp(34px, 5vw, 76px);
}
.gv-hero {
  max-width: 1360px;
  margin: 0 auto;
  padding: 30px clamp(16px, 4vw, 48px) 0;
}
.gv-lede {
  max-width: 600px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.gv-ctl {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 30px;
  margin: 34px 0 10px;
}
.gv-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.gv-evs button {
  padding: 9px 16px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-size: 13px;
  color: var(--ap-ink2);
  transition: all 0.3s;
}
.gv-evs button.on {
  border-color: var(--cy);
  color: var(--ap-ink);
  box-shadow: 0 0 22px -6px var(--cy);
}
.gv-hint {
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--ap-mute);
}
.gv-board {
  position: relative;
  touch-action: none;
  user-select: none;
}
.gv-land {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.gv-line {
  fill: none;
  stroke: var(--cy);
  stroke-width: 1.6;
  filter: drop-shadow(0 0 6px var(--cy));
}
.gv-day {
  position: absolute;
  top: 252px;
  transform: translateX(-50%);
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-mute);
  transition: color 0.4s;
}
.gv-day.blocked {
  color: var(--ap-warn);
}
.gv-chip {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  padding: 0 8px 0 10px;
  border-radius: 10px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  border-left: 3px solid var(--sc);
  cursor: grab;
  will-change: transform;
  transition:
    opacity 0.5s,
    box-shadow 0.4s;
}
.gv-chip:active {
  cursor: grabbing;
  z-index: 3;
}
.gv-chip.hard::before {
  content: '';
  position: absolute;
  inset: -34px;
  z-index: -1;
  border-radius: 50%;
  background: radial-gradient(closest-side, rgba(255, 84, 66, 0.22), transparent);
  animation: gv-field 2.4s ease-in-out infinite;
  pointer-events: none;
}
@keyframes gv-field {
  50% {
    transform: scale(1.18);
    opacity: 0.6;
  }
}
.gv-chip.changed {
  box-shadow: 0 0 0 1.5px var(--cy);
}
.gv-chip.dropped {
  opacity: 0.18;
  pointer-events: none;
}
.gv-chip.shake {
  border-color: var(--ap-accent);
  animation: gv-shake 0.45s;
}
@keyframes gv-shake {
  25% {
    margin-left: -6px;
  }
  50% {
    margin-left: 6px;
  }
  75% {
    margin-left: -3px;
  }
}
.gv-chip .m {
  display: flex;
  align-items: center;
  gap: 5px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.gv-chip .m b {
  color: var(--sc);
  font-weight: 600;
}
.gv-chip .m i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ap-accent);
}
.gv-chip .t {
  font-size: 11.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.small .gv-chip {
  align-items: center;
  padding: 0;
  border-left-width: 1px;
  border-color: var(--sc);
  border-radius: 12px;
}
.small .gv-chip svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: var(--sc);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.small .gv-chip.hard::before {
  inset: -18px;
}
.gv-toast {
  position: absolute;
  top: 6px;
  left: 50%;
  transform: translateX(-50%);
  margin: 0;
  padding: 8px 14px;
  border-radius: 99px;
  background: var(--ap-card);
  border: 1px solid var(--ap-pos);
  font-family: 'JetBrains Mono', monospace;
  font-size: 11.5px;
  white-space: nowrap;
  color: var(--ap-pos);
}
.gv-toast.bad {
  border-color: var(--ap-accent);
  color: var(--ap-accent);
}
.gv-t-enter-active,
.gv-t-leave-active {
  transition:
    opacity 0.3s,
    transform 0.3s;
}
.gv-t-enter-from,
.gv-t-leave-to {
  opacity: 0;
  transform: translate(-50%, -8px);
}
.gv-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  margin-top: 6px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10.5px;
  color: var(--ap-mute);
}
.gv-legend span {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.gv-legend i {
  width: 12px;
  height: 12px;
  border-radius: 50%;
}
.gv-legend .h {
  background: radial-gradient(closest-side, rgba(255, 84, 66, 0.7), transparent);
}
.gv-legend .b {
  border-radius: 2px;
  background: var(--ap-warn);
}
.gv-sec {
  max-width: 1200px;
  margin: 0 auto;
  padding: 140px clamp(16px, 4vw, 40px) 0;
}
.gv-head {
  max-width: 680px;
}
.gv-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--cy);
}
.gv-body {
  font-size: 16px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.gv-pull {
  display: grid;
  grid-template-columns: 340px minmax(0, 1fr);
  gap: 20px;
  margin-top: 36px;
}
.gv-mass {
  position: relative;
  display: grid;
  place-items: center;
  min-height: 300px;
  border-radius: 22px;
  background: radial-gradient(circle, rgba(143, 214, 255, 0.08), transparent 70%), var(--ap-card);
  border: 1px solid var(--ap-line);
  overflow: hidden;
}
.gv-orbits i {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 6px;
  height: 6px;
  margin: -3px;
  border-radius: 50%;
  background: var(--cy);
  box-shadow: 0 0 10px var(--cy);
  animation: gv-orbit 7s linear infinite;
}
.gv-orbits i:nth-child(2) {
  animation-duration: 11s;
  animation-direction: reverse;
  background: var(--ap-run);
  box-shadow: 0 0 10px var(--ap-run);
}
.gv-orbits i:nth-child(3) {
  animation-duration: 15s;
  background: var(--ap-bike);
  box-shadow: 0 0 10px var(--ap-bike);
}
@keyframes gv-orbit {
  from {
    transform: rotate(0deg) translateX(130px) scale(1);
  }
  50% {
    transform: rotate(180deg) translateX(118px) scale(0.7);
  }
  to {
    transform: rotate(360deg) translateX(130px) scale(1);
  }
}
.gv-recs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-top: 36px;
}
.gv-rec {
  opacity: 0;
}
.gv-rec.in {
  animation: gv-drop 0.9s cubic-bezier(0.3, 1.4, 0.5, 1) both;
}
@keyframes gv-drop {
  from {
    opacity: 0;
    transform: translateY(-160px) rotate(-4deg);
  }
  60% {
    opacity: 1;
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.gv-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 170px 16px 130px;
  text-align: center;
}
.gv-end h2 {
  margin-bottom: 24px;
}
.gv-end p {
  margin-top: 14px;
  font-size: 13px;
  color: var(--ap-mute);
}
.gv-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid var(--ap-line);
  font-size: 12px;
  color: var(--ap-mute);
}
.gv-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 960px) {
  .gv-pull {
    grid-template-columns: minmax(0, 1fr);
  }
  .gv-recs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 560px) {
  .gv-bar nav a:first-child {
    display: none;
  }
  .gv-sec {
    padding-top: 100px;
  }
  .gv-recs {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (prefers-reduced-motion: reduce) {
  .gv-chip.hard::before,
  .gv-orbits i {
    animation: none;
  }
  .gv-rec.in {
    animation: none;
    opacity: 1;
  }
}
</style>
