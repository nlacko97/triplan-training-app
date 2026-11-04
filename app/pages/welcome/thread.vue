<script setup lang="ts">
/**
 * Landing design "Thread" (Cadence's flow, drawn). One ink line runs down the
 * page in the left margin and draws itself as you scroll. In each section it
 * swings out and becomes that section's data: overnight HRV, a session's heart
 * rate, a season of fitness, the week's load (which changes with the week).
 */
import { DEMO_EVENTS, placeWeek, type DemoEvent } from '~/utils/landing-demo'
import { APP_LIGHT, FITNESS, HRV_7D, RECORDS, SESSION, dayMinutes } from '~/utils/landing-app'

definePageMeta({ layout: false })
useHead({
  title: 'Thread · Everything you do leaves a line',
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&display=swap' },
  ],
})

const event = ref<DemoEvent['key']>('travel')
const weekLoad = computed(() => dayMinutes(placeWeek('tri', event.value)))

/* series per section, each normalised to 0–1 (1 = top of the chart) */
const norm = (v: number[], lo?: number, hi?: number) => {
  const a = lo ?? Math.min(...v)
  const b = hi ?? Math.max(...v)
  return v.map((x) => (x - a) / (b - a || 1))
}
const SERIES: Record<string, () => number[]> = {
  hero: () => Array.from({ length: 80 }, (_, i) => 0.5 + Math.sin(i / 5) * 0.18 + Math.sin(i / 1.7) * 0.05),
  hrv: () => norm(HRV_7D, 45, 72),
  session: () => norm(SESSION.filter((_, i) => i % 3 === 0).map((s) => s.hr), 95, 180),
  season: () => norm(FITNESS.filter((_, i) => i % 2 === 0).map((f) => f.ctl), 40, 100),
  week: () => {
    // a step line: one flat run per day
    const m = weekLoad.value
    return norm(m.flatMap((v) => Array.from({ length: 8 }, () => v)), 0, 260)
  },
}

const root = ref<HTMLElement | null>(null)
type Seg = { sec: HTMLElement; chart: HTMLElement | null; key: string; svg: SVGSVGElement; path: SVGPathElement; pen: SVGCircleElement; len: number }
let segs: Seg[] = []
const gutter = ref(56)

function build(seg: Seg) {
  const w = seg.sec.clientWidth
  const h = seg.sec.clientHeight
  seg.svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
  const g = gutter.value
  let d = `M${g} 0`
  if (seg.chart) {
    const sr = seg.sec.getBoundingClientRect()
    const cr = seg.chart.getBoundingClientRect()
    const x0 = cr.left - sr.left
    const y0 = cr.top - sr.top
    const cw = cr.width
    const ch = cr.height
    const pts = SERIES[seg.key]!()
    const P = pts.map((v, i) => [x0 + (i / (pts.length - 1)) * cw, y0 + (1 - v) * ch] as const)
    const first = P[0]!
    const last = P[P.length - 1]!
    d += ` L${g} ${Math.max(0, first[1] - 120)} C${g} ${first[1]} ${g} ${first[1]} ${first[0]} ${first[1]}`
    for (const [x, y] of P) d += ` L${x.toFixed(1)} ${y.toFixed(1)}`
    // return to the margin through the gap under the chart, never across the cards
    const back = y0 + ch + 26
    const tx = Math.min(w - 4, last[0] + 22)
    d += ` C${tx} ${last[1]} ${tx} ${back} ${last[0]} ${back} L${g + 40} ${back} C${g} ${back} ${g} ${back} ${g} ${back + 40}`
  }
  d += ` L${g} ${h}`
  seg.path.setAttribute('d', d)
  seg.len = seg.path.getTotalLength()
}
function buildAll() {
  gutter.value = innerWidth < 700 ? 16 : 56
  segs.forEach(build)
  draw()
}
function draw() {
  const vh = innerHeight
  for (const s of segs) {
    const r = s.sec.getBoundingClientRect()
    const p = Math.min(1, Math.max(0, (vh * 0.62 - r.top) / r.height))
    s.path.style.strokeDashoffset = String(1 - p)
    if (s.len) {
      const pt = s.path.getPointAtLength(s.len * p)
      s.pen.setAttribute('cx', pt.x.toFixed(1))
      s.pen.setAttribute('cy', pt.y.toFixed(1))
      s.pen.style.opacity = p > 0.002 && p < 0.998 ? '1' : '0'
    }
  }
}
let raf = 0
const onScroll = () => {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(draw)
}
let ro: ResizeObserver | undefined
onMounted(() => {
  segs = [...root.value!.querySelectorAll<HTMLElement>('[data-line]')].map((sec) => ({
    sec,
    key: sec.dataset.line!,
    chart: sec.querySelector<HTMLElement>('.th-chart'),
    svg: sec.querySelector<SVGSVGElement>('.th-svg')!,
    path: sec.querySelector<SVGPathElement>('.th-path')!,
    pen: sec.querySelector<SVGCircleElement>('.th-pen')!,
    len: 0,
  }))
  buildAll()
  addEventListener('scroll', onScroll, { passive: true })
  ro = new ResizeObserver(() => buildAll())
  ro.observe(root.value!)
})
watch(weekLoad, () => nextTick(() => {
  const s = segs.find((x) => x.key === 'week')
  if (s) {
    build(s)
    draw()
  }
}))
onBeforeUnmount(() => {
  removeEventListener('scroll', onScroll)
  cancelAnimationFrame(raf)
  ro?.disconnect()
})
</script>

<template>
  <div ref="root" class="th" :style="APP_LIGHT">
    <header class="th-bar">
      <NuxtLink to="/welcome" class="th-logo"><i />thread</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="th-btn th-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="th-sec th-hero" data-line="hero">
      <svg class="th-svg" aria-hidden="true"><path class="th-path" pathLength="1" /><circle class="th-pen" r="5" /></svg>
      <p class="th-k">AI coaching · run, ride, swim</p>
      <h1>Everything you do<br /><em>leaves a line.</em></h1>
      <p class="th-lede">Every heartbeat overnight, every rep, every week. An AI coach follows the line, reads where it’s heading and adjusts the plan before it bends the wrong way.</p>
      <div class="th-chart th-chart--hero" />
      <NuxtLink to="/register" class="th-btn">Request access</NuxtLink>
    </section>

    <section class="th-sec" data-line="hrv">
      <svg class="th-svg" aria-hidden="true"><path class="th-path" pathLength="1" /><circle class="th-pen" r="5" /></svg>
      <p class="th-k">01 · Overnight</p>
      <h2>Sixty nights,<br /><em>one normal.</em></h2>
      <p class="th-body">That’s your HRV, seven-day average, the last two months. The coach knows what normal looks like for you, so it notices the dip at the end before you feel it.</p>
      <div class="th-chart"><span class="th-ann">HRV · 7-day average · dips 10% under your normal</span></div>
      <LandingReveal v-slot="{ shown }" class="th-cards">
        <LandingAppRing :strained="shown" :size="190" class="th-ring" />
        <LandingAppSleep :show="shown" />
      </LandingReveal>
    </section>

    <section class="th-sec" data-line="session">
      <svg class="th-svg" aria-hidden="true"><path class="th-path" pathLength="1" /><circle class="th-pen" r="5" /></svg>
      <p class="th-k">02 · One session</p>
      <h2>Three climbs,<br /><em>three reps.</em></h2>
      <p class="th-body">The same line, now a threshold ride’s heart rate. The coach finds each rep, checks it against the plan, and watches how much the heart drifts while the power holds.</p>
      <div class="th-chart"><span class="th-ann">Heart rate · 3 × 12′ threshold · drift 3.1%</span></div>
      <LandingReveal v-slot="{ shown }" class="th-cards">
        <LandingAppZones :show="shown" :decoupling="false" />
        <LandingAppDebrief :autoplay="shown" />
      </LandingReveal>
    </section>

    <section class="th-sec" data-line="season">
      <svg class="th-svg" aria-hidden="true"><path class="th-path" pathLength="1" /><circle class="th-pen" r="5" /></svg>
      <p class="th-k">03 · A season</p>
      <h2>Six months,<br /><em>slowly upward.</em></h2>
      <p class="th-body">Now it’s fitness. Each lighter week makes a small dip, then the climb carries on. Every month leaves a calendar, every breakthrough a record.</p>
      <div class="th-chart"><span class="th-ann">Fitness (CTL) · May to October · 52 → 88</span></div>
      <LandingReveal v-slot="{ shown }" class="th-cards th-cards--3">
        <LandingAppMonth :show="shown" />
        <div class="th-recs">
          <LandingAppRecord :rec="RECORDS[0]!" :show="shown" />
          <LandingAppRecord :rec="RECORDS[1]!" :show="shown" />
        </div>
      </LandingReveal>
    </section>

    <section class="th-sec" data-line="week">
      <svg class="th-svg" aria-hidden="true"><path class="th-path" pathLength="1" /><circle class="th-pen" r="5" /></svg>
      <p class="th-k">04 · Next week</p>
      <h2>Then the line<br /><em>bends around life.</em></h2>
      <p class="th-body">The line is next week’s load, day by day. Tell the coach what’s coming and watch it redraw: quality kept, hard days apart, nothing changed until you accept.</p>
      <div class="th-evs">
        <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" @click="event = e.key">{{ e.label }}</button>
      </div>
      <div class="th-chart th-chart--week"><span class="th-ann">Minutes per day, Monday to Sunday</span></div>
      <div class="th-weekrow">
        <LandingAppWeek :event="event" ghosts />
        <LandingAppChat :event="event" />
      </div>
    </section>

    <section class="th-end">
      <h2>Pick up<br /><em>the thread.</em></h2>
      <NuxtLink to="/register" class="th-btn">Request access</NuxtLink>
      <p>Garmin or intervals.icu · free during the beta</p>
    </section>

    <footer class="th-foot">
      <span>Thread · a working name for TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.th {
  --serif: 'Cormorant Garamond', Georgia, serif;
  --line: #1a1612;
  --red: #ce281b;
  --pad: 130px;
  min-height: 100vh;
  background: #f7f4ec;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.th-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
}
.th-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--serif);
  font-style: italic;
  font-weight: 600;
  font-size: 28px;
}
.th-logo i {
  width: 26px;
  height: 2px;
  background: var(--line);
  border-radius: 2px;
  position: relative;
}
.th-logo i::after {
  content: '';
  position: absolute;
  right: -3px;
  top: -2.5px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--red);
}
.th-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.th-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--line);
  color: #f7f4ec;
  font-weight: 600;
  font-size: 15px;
  transition: background 0.25s;
}
.th-btn:hover {
  background: var(--red);
}
.th-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.th-sec {
  position: relative;
  max-width: 1280px;
  margin: 0 auto;
  padding: 90px clamp(16px, 4vw, 48px) 120px var(--pad);
}
.th-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}
.th-path {
  fill: none;
  stroke: var(--line);
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
}
.th-pen {
  fill: var(--red);
  opacity: 0;
  filter: drop-shadow(0 0 6px rgba(206, 40, 27, 0.5));
}
.th-k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--red);
}
h1,
h2 {
  font-family: var(--serif);
  font-weight: 500;
  letter-spacing: -0.02em;
  line-height: 0.95;
}
h1 em,
h2 em {
  font-style: italic;
  color: var(--red);
}
h1 {
  margin: 16px 0 22px;
  font-size: clamp(56px, 8.6vw, 136px);
}
h2 {
  margin: 12px 0 16px;
  font-size: clamp(44px, 6vw, 92px);
}
.th-lede,
.th-body {
  max-width: 560px;
  font-size: 17px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.th-chart {
  position: relative;
  height: 220px;
  margin: 50px 0 60px;
}
.th-chart--hero {
  height: 130px;
  margin: 30px 0 40px;
}
.th-chart--week {
  height: 150px;
  margin: 30px 0 40px;
}
.th-ann {
  position: absolute;
  top: -26px;
  left: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--ap-mute);
}
.th-cards {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}
.th-cards--3 {
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
}
.th-ring {
  justify-self: center;
}
.th-recs {
  display: grid;
  gap: 16px;
}
.th-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 26px;
}
.th-evs button {
  padding: 9px 16px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  background: #fff;
  font-size: 13px;
  color: var(--ap-mute);
  transition: all 0.25s;
}
.th-evs button.on {
  background: var(--line);
  border-color: var(--line);
  color: #f7f4ec;
}
.th-weekrow {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 20px;
  align-items: start;
}
.th-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 120px 16px 130px;
  text-align: center;
}
.th-end h2 {
  margin-bottom: 24px;
}
.th-end p {
  margin-top: 14px;
  font-size: 13px;
  color: var(--ap-mute);
}
.th-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid var(--ap-line);
  font-size: 12px;
  color: var(--ap-mute);
}
.th-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 960px) {
  .th-cards,
  .th-cards--3,
  .th-weekrow {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 700px) {
  .th {
    --pad: 40px;
  }
  .th-sec {
    padding-right: 16px;
  }
  .th-bar nav a:first-child {
    display: none;
  }
  .th-chart {
    height: 160px;
  }
}
</style>
