<script setup lang="ts">
/**
 * Fitness chart: ONE view at a time, chosen by the three hero tiles on the
 * Fitness page (`view`), so you only ever read one thing:
 *   - fitness: CTL as a heavy line on an axis fitted to its own range (a +6
 *              climb is visible, not a flat sliver above 0), start and end
 *              marked, the change spelled out
 *   - fatigue: CTL and ATL on ONE scale fitted to both (no day cut off, race-day
 *              spikes included); the gap is shaded warm where fatigue is above
 *              fitness, calm where it is below
 *   - form:    TSB on the zone bands from shared/formZones.ts
 * Each view has one plain sentence above it. Annotations
 * (<ProgressTimelineMarkers>) sit on top; hover anywhere for the day's three
 * numbers. The tooltip is an HTML card above the SVG (z-30) and also lists any
 * annotation on that day, so nothing is hidden under it. The SVG is drawn 1:1
 * with the screen (useChartWidth) so labels stay readable at 390px.
 */
import type { Annotation, AnnotationsResponse } from '~~/shared/progress'
import { FORM_ZONE_LABEL, formZone, TSB_DETRAINED, TSB_FRESH, TSB_OVERREACHING, TSB_PRODUCTIVE } from '~/utils/formZones'
import { fmtDay, markersOn, markerText, TIP_CLASS, tipSideStyle } from '~/components/progress/format'

type FormPoint = { date: string; atl: number | null; ctl: number | null; tsb: number | null; load: number }
export type FormView = 'fitness' | 'fatigue' | 'form'
const props = withDefaults(defineProps<{ form: FormPoint[]; annotations?: AnnotationsResponse | null; view?: FormView }>(), { view: 'fitness', annotations: null })

const root = ref<HTMLElement | null>(null)
const W = useChartWidth(root, 640)
const narrow = computed(() => W.value < 480)
const PAD_L = 30
const PAD_R = computed(() => (narrow.value ? 50 : 80))
const hasNotes = computed(() => !!props.annotations && (props.annotations.markers.length > 0 || props.annotations.phases.length > 0))
const TOP = computed(() => (hasNotes.value ? 22 : 12))
/** One panel, whichever view: taller on desktop, still compact on a phone. */
const PANEL_H = computed(() => (narrow.value ? 196 : 236))
const FIT_H = PANEL_H
const VS_H = PANEL_H
const fitBottom = computed(() => TOP.value + PANEL_H.value)
const vsBottom = fitBottom
const tsbTop = computed(() => TOP.value)
const TOTAL_H = computed(() => fitBottom.value + 20)
const TSB_H = PANEL_H

const TSB_MAX = 30
const TSB_MIN = -45
const tsbY = (v: number) => {
  const c = Math.max(TSB_MIN, Math.min(TSB_MAX, v))
  return tsbTop.value + ((TSB_MAX - c) / (TSB_MAX - TSB_MIN)) * TSB_H.value
}

function smooth(c: { x: number; y: number }[]) {
  if (c.length < 2) return c.length ? `M${c[0]!.x},${c[0]!.y}` : ''
  let d = `M${c[0]!.x},${c[0]!.y}`
  for (let i = 0; i < c.length - 1; i++) {
    const p0 = c[i === 0 ? 0 : i - 1]!
    const p1 = c[i]!
    const p2 = c[i + 1]!
    const p3 = c[i + 2 < c.length ? i + 2 : i + 1]!
    d += ` C${(p1.x + (p2.x - p0.x) / 6).toFixed(1)},${(p1.y + (p2.y - p0.y) / 6).toFixed(1)} ${(p2.x - (p3.x - p1.x) / 6).toFixed(1)},${(p2.y - (p3.y - p1.y) / 6).toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`
  }
  return d
}

/** CTL axis: the visible CTL range plus 18% each side, never narrower than 8 points. */
function fitDomain(values: number[]): { lo: number; hi: number } {
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const span = Math.max(hi - lo, 8)
  const mid = (hi + lo) / 2
  const pad = span * 0.18
  return { lo: mid - span / 2 - pad, hi: mid + span / 2 + pad }
}
function niceStep(range: number, target = 4): number {
  const raw = range / target
  return [1, 2, 5, 10, 20, 50].find((s) => s >= raw) ?? 50
}

const chart = computed(() => {
  const pts = props.form.filter((p) => p.ctl !== null || p.atl !== null)
  if (pts.length === 0) return null
  const padR = PAD_R.value
  const innerW = W.value - PAD_L - padR
  const xStep = pts.length > 1 ? innerW / (pts.length - 1) : 0
  const ctlVals = pts.map((p) => p.ctl).filter((v): v is number => v !== null)
  const dom = fitDomain(ctlVals.length ? ctlVals : [0, 8])
  const fy = (v: number) => fitBottom.value - ((v - dom.lo) / (dom.hi - dom.lo)) * FIT_H.value
  // middle panel: one scale for both lines, 8% headroom, never clipped
  const both = pts.flatMap((p) => [p.ctl, p.atl]).filter((v): v is number => v !== null)
  const vLo = Math.min(...both)
  const vHi = Math.max(...both)
  const vPad = Math.max(vHi - vLo, 8) * 0.08
  const vDom = { lo: vLo - vPad, hi: vHi + vPad }
  const vy = (v: number) => vsBottom.value - ((v - vDom.lo) / (vDom.hi - vDom.lo)) * VS_H.value

  const P = pts.map((p, i) => ({
    x: PAD_L + xStep * i,
    ctl: p.ctl,
    atl: p.atl,
    tsb: p.tsb,
    date: p.date,
    yCtl: p.ctl !== null ? fy(p.ctl) : null,
    yAtl: p.atl !== null ? vy(p.atl) : null,
    yCtlVs: p.ctl !== null ? vy(p.ctl) : null,
    yTsb: p.tsb !== null ? tsbY(p.tsb) : null,
  }))
  const ctlPts = P.filter((p) => p.yCtl !== null).map((p) => ({ x: p.x, y: p.yCtl! }))
  const ctlLine = smooth(ctlPts)
  // straight segments in the middle panel, so the shaded gap and the lines agree exactly
  const lin = (pts2: { x: number; y: number }[]) => pts2.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ')
  const vsCtlLine = lin(P.filter((p) => p.yCtlVs !== null).map((p) => ({ x: p.x, y: p.yCtlVs! })))
  const vsAtlLine = lin(P.filter((p) => p.yAtl !== null).map((p) => ({ x: p.x, y: p.yAtl! })))
  // gap between the lines: fatigue above fitness = warm, below = calm; split at the crossings
  let warmGap = ''
  let calmGap = ''
  type Pt = { x: number; y: number }
  let run: { warm: boolean; ctl: Pt[]; atl: Pt[] } | null = null
  const flush = () => {
    if (run && run.ctl.length >= 2) {
      const d = `${[...run.ctl, ...[...run.atl].reverse()].map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ')} Z `
      if (run.warm) warmGap += d
      else calmGap += d
    }
    run = null
  }
  for (let i = 0; i < P.length; i++) {
    const p1 = P[i]!
    if (p1.yAtl === null || p1.yCtlVs === null) {
      flush()
      continue
    }
    const d1 = p1.yCtlVs - p1.yAtl // > 0: ATL is higher on screen (fatigue above fitness)
    if (!run) {
      run = { warm: d1 >= 0, ctl: [{ x: p1.x, y: p1.yCtlVs }], atl: [{ x: p1.x, y: p1.yAtl }] }
      continue
    }
    const p0 = P[i - 1]!
    const d0 = p0.yCtlVs! - p0.yAtl!
    if (run.warm ? d1 < 0 : d1 > 0) {
      const t = d0 / (d0 - d1)
      const c = { x: p0.x + (p1.x - p0.x) * t, y: p0.yCtlVs! + (p1.yCtlVs - p0.yCtlVs!) * t }
      run.ctl.push(c)
      run.atl.push(c)
      const warmNow: boolean = !(run.warm as boolean)
      flush()
      run = { warm: warmNow, ctl: [c], atl: [c] }
    }
    run.ctl.push({ x: p1.x, y: p1.yCtlVs })
    run.atl.push({ x: p1.x, y: p1.yAtl })
  }
  flush()
  const last = P[P.length - 1]!
  // end labels, nudged apart when the two lines finish close together
  let vsLabels: { atlY: number; ctlY: number } | null = null
  if (last.yAtl !== null && last.yCtlVs !== null) {
    let atlY = last.yAtl + 3
    let ctlY = last.yCtlVs + 3
    const gap = Math.abs(atlY - ctlY)
    if (gap < 11) {
      const push = (11 - gap) / 2
      if (atlY <= ctlY) {
        atlY -= push
        ctlY += push
      } else {
        atlY += push
        ctlY -= push
      }
    }
    vsLabels = { atlY, ctlY }
  }
  const vsStep = niceStep(vDom.hi - vDom.lo, 5)
  const vsTicks: Array<{ v: number; y: number }> = []
  for (let v = Math.ceil(vDom.lo / vsStep) * vsStep; v <= vDom.hi; v += vsStep) vsTicks.push({ v, y: vy(v) })
  const tsbLine = smooth(P.filter((p) => p.yTsb !== null).map((p) => ({ x: p.x, y: p.yTsb! })))

  const step = niceStep(dom.hi - dom.lo)
  const fitTicks: Array<{ v: number; y: number }> = []
  for (let v = Math.ceil(dom.lo / step) * step; v <= dom.hi; v += step) fitTicks.push({ v, y: fy(v) })

  const labelStep = Math.max(1, Math.ceil(pts.length / (narrow.value ? 4 : 6)))
  const xLabels = P.filter((_, i) => i % labelStep === 0 || i === pts.length - 1)
    .filter((p, i, arr) => i === arr.length - 1 || arr[arr.length - 1]!.x - p.x > 44)
    .map((p, idx, arr) => ({
      x: p.x,
      anchor: idx === 0 ? 'start' : idx === arr.length - 1 ? 'end' : 'middle',
      label: new Date(`${p.date}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }),
    }))

  const zones = [
    { key: 'detrained', y0: tsbY(TSB_MAX), y1: tsbY(TSB_DETRAINED), fill: 'var(--mute-2)', op: 0.1 },
    { key: 'fresh', y0: tsbY(TSB_DETRAINED), y1: tsbY(TSB_FRESH), fill: 'var(--positive)', op: 0.1 },
    { key: 'neutral', y0: tsbY(TSB_FRESH), y1: tsbY(TSB_PRODUCTIVE), fill: 'var(--line)', op: 0.0 },
    { key: 'productive', y0: tsbY(TSB_PRODUCTIVE), y1: tsbY(TSB_OVERREACHING), fill: 'var(--ink)', op: 0.06 },
    { key: 'overreaching', y0: tsbY(TSB_OVERREACHING), y1: tsbY(TSB_MIN), fill: 'var(--warn)', op: 0.12 },
  ] as const

  const first = pts[0]!.date
  const dayMs = 86_400_000
  const xOf = (iso: string) => PAD_L + ((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / dayMs) * xStep

  // then → now: first and last day that have a CTL value
  const withCtl = P.filter((p) => p.ctl !== null)
  const start = withCtl[0] ?? null
  const end = withCtl[withCtl.length - 1] ?? null
  const change = start && end && start !== end ? { start, end, delta: end.ctl! - start.ctl! } : null
  return { P, ctlLine, vsLabels, vsCtlLine, vsAtlLine, warmGap, calmGap, vsTicks, tsbLine, fitTicks, xLabels, zones, zeroY: tsbY(0), xOf, from: first, to: last.date, last, change, padR }
})

/** "Fitness +6.2 since 12 Aug": the numbers are the same CTL values the tooltip shows. */
const summary = computed(() => {
  const c = chart.value?.change
  if (!c) return null
  const d = c.delta
  const tone = d >= 1.5 ? 'up' : d <= -1.5 ? 'down' : 'flat'
  const signed = `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d).toFixed(1)}`
  return {
    tone,
    signed,
    word: tone === 'up' ? 'Fitness up' : tone === 'down' ? 'Fitness down' : 'Fitness steady',
    since: fmtDay(c.start.date, false),
    from: c.start.ctl!.toFixed(1),
    to: c.end.ctl!.toFixed(1),
  }
})

const hoverIdx = ref<number | null>(null)
const pinned = ref<Annotation | null>(null)
function onMove(evt: PointerEvent) {
  const c = chart.value
  if (!c) return
  const r = (evt.currentTarget as SVGElement).getBoundingClientRect()
  const x = ((evt.clientX - r.left) / r.width) * W.value
  let nearest = 0
  let min = Infinity
  for (let i = 0; i < c.P.length; i++) {
    const d = Math.abs(c.P[i]!.x - x)
    if (d < min) {
      min = d
      nearest = i
    }
  }
  hoverIdx.value = nearest
}
function onLeave(evt: PointerEvent) {
  // touch: keep the readout after the finger lifts; mouse: clear it
  if (evt.pointerType === 'mouse') {
    hoverIdx.value = null
    pinned.value = null
  }
}
function onMarker(v: { marker: Annotation; x: number } | null) {
  pinned.value = v?.marker ?? null
  const c = chart.value
  // a glyph hover also moves the readout to that day, so the tooltip is about what you point at
  if (v && c) {
    const i = c.P.findIndex((p) => p.date >= v.marker.date)
    if (i >= 0) hoverIdx.value = i
  }
}
const hover = computed(() => (hoverIdx.value !== null && chart.value ? chart.value.P[hoverIdx.value] ?? null : null))
const hoverPct = computed(() => (hover.value ? (hover.value.x / W.value) * 100 : 50))
const hoverNotes = computed(() => {
  const h = hover.value
  const list = h && props.annotations ? markersOn(props.annotations.markers, h.date) : []
  const p = pinned.value
  if (p && !list.some((m) => m.date === p.date && m.label === p.label)) list.unshift(p)
  return list
})
const SENTENCE: Record<FormView, string> = {
  fitness: 'Fitness: your 6-week training average. Up means fitter.',
  fatigue: "Fatigue vs fitness: when the fatigue line rises above the fitness line, you're carrying more fatigue than usual.",
  form: 'Form: fitness minus fatigue. Below zero while building, above zero when rested.',
}
const sign = (v: number) => (v > 0 ? '+' : '') + v.toFixed(1)
</script>

<template>
  <div v-if="!chart" class="py-10 text-center text-[12px] font-mono uppercase tracking-mono text-mute-2">No form data yet</div>
  <div v-else ref="root" class="relative">
    <!-- One plain sentence: what this view is, and how to read it -->
    <p class="text-[13px] text-ink-2 leading-snug mb-3">{{ SENTENCE[view] }}</p>

    <!-- fitness: then → now in words, before the picture -->
    <div v-if="view === 'fitness' && summary" class="flex items-baseline gap-x-3 gap-y-0.5 flex-wrap mb-3">
      <span
        class="font-display font-extrabold text-[26px] md:text-[30px] leading-none tnum"
        :class="{ 'text-positive': summary.tone === 'up', 'text-warn': summary.tone === 'down', 'text-ink': summary.tone === 'flat' }"
        >{{ summary.signed }}</span
      >
      <span class="text-[13px] text-ink font-medium">{{ summary.word }} since {{ summary.since }}</span>
      <span class="text-[11px] font-mono text-mute tnum">CTL {{ summary.from }} → {{ summary.to }}</span>
    </div>

    <!-- fatigue: two lines and a shaded gap need a key -->
    <div v-if="view === 'fatigue'" class="flex items-center gap-x-4 gap-y-1 mb-2 text-[11px] font-mono uppercase tracking-mono flex-wrap">
      <span class="flex items-center gap-1.5"><span class="w-3 h-[3px] bg-ink inline-block rounded" /><span class="text-mute">Fitness</span></span>
      <span class="flex items-center gap-1.5"><span class="w-3 h-[2px] bg-accent inline-block rounded" /><span class="text-mute">Fatigue</span></span>
      <span class="flex items-center gap-1.5"><span class="w-3 h-2 inline-block rounded-sm bg-warn/30" /><span class="text-mute">Carrying more fatigue</span></span>
      <span class="flex items-center gap-1.5"><span class="w-3 h-2 inline-block rounded-sm bg-positive/30" /><span class="text-mute">Fresher</span></span>
    </div>

    <svg
      :viewBox="`0 0 ${W} ${TOTAL_H}`"
      :width="W"
      :height="TOTAL_H"
      class="block w-full h-auto cursor-crosshair select-none"
      style="touch-action: pan-y"
      role="img"
      :aria-label="`${view === 'fitness' ? 'Fitness' : view === 'fatigue' ? 'Fatigue versus fitness' : 'Form'} chart. Fitness ${chart.last.ctl?.toFixed(0) ?? '—'}${summary ? `, ${summary.word.toLowerCase()} ${summary.signed} since ${summary.since}` : ''}, fatigue ${chart.last.atl?.toFixed(0) ?? '—'}, form ${chart.last.tsb !== null ? sign(chart.last.tsb) : '—'}`"
      @pointermove="onMove"
      @pointerdown="onMove"
      @pointerleave="onLeave"
    >
      <!-- ───── fitness view: axis fitted to CTL's range, not zero-based ───── -->
      <template v-if="view === 'fitness'">
        <line v-for="t in chart.fitTicks" :key="`g${t.v}`" :x1="PAD_L" :x2="W - chart.padR" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" opacity="0.7" />
        <text v-for="t in chart.fitTicks" :key="`gl${t.v}`" :x="PAD_L - 6" :y="t.y + 3" text-anchor="end" fill="var(--mute-2)" class="fc-tick">{{ t.v }}</text>
        <!-- "then" level carried across, so the rise or fall reads against it -->
        <line
          v-if="chart.change && chart.change.start.yCtl !== null"
          :x1="chart.change.start.x"
          :x2="chart.change.end.x"
          :y1="chart.change.start.yCtl"
          :y2="chart.change.start.yCtl"
          stroke="var(--mute)"
          stroke-width="1"
          stroke-dasharray="3 4"
          opacity="0.8"
        />
        <path :d="chart.ctlLine" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        <template v-if="chart.change && chart.change.start.yCtl !== null && chart.change.end.yCtl !== null">
          <circle :cx="chart.change.start.x" :cy="chart.change.start.yCtl" r="4.5" fill="var(--surface)" stroke="var(--ink)" stroke-width="2" />
          <text :x="chart.change.start.x + 2" :y="chart.change.start.yCtl + (chart.change.delta >= 0 ? 17 : -10)" fill="var(--ink-2)" class="fc-end">{{ chart.change.start.ctl?.toFixed(1) }}</text>
          <line
            :x1="chart.change.end.x + 7"
            :x2="chart.change.end.x + 7"
            :y1="chart.change.start.yCtl"
            :y2="chart.change.end.yCtl"
            :stroke="summary?.tone === 'up' ? 'var(--positive)' : summary?.tone === 'down' ? 'var(--warn)' : 'var(--mute)'"
            stroke-width="2.5"
            stroke-linecap="round"
          />
          <circle :cx="chart.change.end.x" :cy="chart.change.end.yCtl" r="5" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" />
          <text :x="chart.change.end.x + 14" :y="chart.change.end.yCtl - 1" fill="var(--ink)" class="fc-end">{{ chart.change.end.ctl?.toFixed(1) }}</text>
          <text v-if="summary" :x="chart.change.end.x + 14" :y="chart.change.end.yCtl + 11" fill="var(--mute)" class="fc-tick">{{ summary.signed }}</text>
        </template>
        <template v-else-if="chart.last.yCtl !== null">
          <circle :cx="chart.last.x" :cy="chart.last.yCtl" r="5" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" />
          <text :x="chart.last.x + 10" :y="chart.last.yCtl + 3" fill="var(--ink)" class="fc-end">{{ chart.last.ctl?.toFixed(1) }}</text>
        </template>
      </template>

      <!-- ───── fatigue view: one scale fitted to both lines (nothing cut off); the gap is shaded ───── -->
      <template v-else-if="view === 'fatigue'">
        <line v-for="t in chart.vsTicks" :key="`vg${t.v}`" :x1="PAD_L" :x2="W - chart.padR" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" opacity="0.7" />
        <text v-for="t in chart.vsTicks" :key="`vl${t.v}`" :x="PAD_L - 6" :y="t.y + 3" text-anchor="end" fill="var(--mute-2)" class="fc-tick">{{ t.v }}</text>
        <path :d="chart.warmGap" fill="var(--warn)" fill-opacity="0.26" />
        <path :d="chart.calmGap" fill="var(--positive)" fill-opacity="0.24" />
        <path :d="chart.vsAtlLine" fill="none" stroke="var(--accent)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
        <path :d="chart.vsCtlLine" fill="none" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
        <template v-if="chart.vsLabels">
          <text :x="chart.last.x + 8" :y="chart.vsLabels.atlY" fill="var(--mute)" class="fc-tick fc-lab">ATL {{ chart.last.atl?.toFixed(0) }}</text>
          <text :x="chart.last.x + 8" :y="chart.vsLabels.ctlY" fill="var(--ink)" class="fc-tick fc-lab">CTL {{ chart.last.ctl?.toFixed(0) }}</text>
        </template>
      </template>

      <!-- ───── form view: TSB on the zone bands ───── -->
      <template v-else>
        <rect v-for="z in chart.zones" :key="z.key" :x="PAD_L" :y="z.y0" :width="W - PAD_L - chart.padR" :height="Math.max(0, z.y1 - z.y0)" :fill="z.fill" :fill-opacity="z.op * 1.6" />
        <line :x1="PAD_L" :x2="W - chart.padR" :y1="chart.zeroY" :y2="chart.zeroY" stroke="var(--mute-2)" stroke-width="1" stroke-dasharray="3 3" />
        <text v-for="z in chart.zones.filter((zz) => zz.y1 - zz.y0 >= 12)" :key="`zl${z.key}`" :x="PAD_L + 6" :y="z.y0 + 12" fill="var(--mute)" class="fc-tick">{{ FORM_ZONE_LABEL[z.key] }}</text>
        <text :x="PAD_L - 6" :y="chart.zeroY + 3" text-anchor="end" fill="var(--mute-2)" class="fc-tick">0</text>
        <path :d="chart.tsbLine" fill="none" stroke="var(--ink)" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" />
        <template v-if="chart.last.yTsb !== null">
          <circle :cx="chart.last.x" :cy="chart.last.yTsb" r="5" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" />
          <text :x="chart.last.x + 10" :y="chart.last.yTsb + 3" fill="var(--ink)" class="fc-end">{{ chart.last.tsb !== null ? sign(chart.last.tsb) : '' }}</text>
        </template>
      </template>

      <text v-for="(l, i) in chart.xLabels" :key="`x${i}`" :x="l.x" :y="TOTAL_H - 4" :text-anchor="l.anchor" fill="var(--mute-2)" class="fc-tick">{{ l.label }}</text>

      <template v-if="hover">
        <line :x1="hover.x" :x2="hover.x" :y1="TOP" :y2="fitBottom" stroke="var(--ink)" stroke-width="1" opacity="0.25" pointer-events="none" />
        <circle v-if="view === 'fitness' && hover.yCtl !== null" :cx="hover.x" :cy="hover.yCtl" r="4" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" pointer-events="none" />
        <template v-else-if="view === 'fatigue'">
          <circle v-if="hover.yAtl !== null" :cx="hover.x" :cy="hover.yAtl" r="3.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2" pointer-events="none" />
          <circle v-if="hover.yCtlVs !== null" :cx="hover.x" :cy="hover.yCtlVs" r="3.5" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" pointer-events="none" />
        </template>
        <circle v-else-if="view === 'form' && hover.yTsb !== null" :cx="hover.x" :cy="hover.yTsb" r="4" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" pointer-events="none" />
      </template>

      <!-- annotations last in the SVG so their glyphs get the hover; their label is shown in the HTML tooltip below -->
      <ProgressTimelineMarkers
        v-if="annotations && hasNotes"
        :markers="annotations.markers"
        :phases="annotations.phases"
        :x-of="chart.xOf"
        :from="chart.from"
        :to="chart.to"
        :top="2"
        :bottom="fitBottom"
        :left="PAD_L"
        :right="W - chart.padR"
        @hover="onMarker"
      />
    </svg>

    <p v-if="view !== 'form'" class="text-[10.5px] font-mono text-mute-2 mt-1.5">
      {{ view === 'fitness' ? 'Axis zoomed to your fitness range, not from 0' : 'Axis zoomed to both lines, not from 0' }}
    </p>

    <div v-if="annotations && hasNotes" class="mt-2">
      <ProgressMarkersLegend :markers="annotations.markers" :from="chart.from" :to="chart.to" :phases="annotations.phases.length > 0" />
    </div>

    <!-- Tooltip: HTML above everything (z-30), opaque card, beside the crosshair, never wider than half the chart.
         All three numbers whichever view you are on. -->
    <div v-if="hover" :class="[TIP_CLASS, 'text-[11px]']" :style="tipSideStyle(hoverPct, `${TOP + 6}px`)" role="status">
      <div v-for="(m, i) in hoverNotes" :key="`${m.date}-${i}`" class="mb-1.5 pb-1.5 border-b border-line/70 text-ink break-words line-clamp-3">
        <span class="text-accent mr-1">●</span>{{ markerText(m) }}
      </div>
      <div class="text-mute uppercase tracking-mono mb-1.5">{{ fmtDay(hover.date) }}</div>
      <div class="flex justify-between gap-3"><span class="text-mute">Fitness</span><span class="text-ink tnum" :class="{ 'font-bold': view === 'fitness' }">{{ hover.ctl?.toFixed(1) ?? '—' }}</span></div>
      <div v-if="view === 'fitness' && chart.change && hover.ctl !== null && hover.date !== chart.change.start.date" class="flex justify-between gap-3 mt-0.5">
        <span class="text-mute-2">vs {{ fmtDay(chart.change.start.date, false) }}</span>
        <span class="text-mute-2 tnum">{{ sign(hover.ctl - chart.change.start.ctl!) }}</span>
      </div>
      <div class="flex justify-between gap-3 mt-0.5"><span class="text-mute">Fatigue</span><span class="text-ink tnum" :class="{ 'font-bold': view === 'fatigue' }">{{ hover.atl?.toFixed(1) ?? '—' }}</span></div>
      <div class="flex justify-between gap-3 mt-0.5 pt-1 border-t border-line/70">
        <span class="text-mute">Form</span>
        <span class="tnum text-ink" :class="{ 'font-bold': view === 'form' }">{{ hover.tsb !== null ? sign(hover.tsb) : '—' }}</span>
      </div>
      <div v-if="hover.tsb !== null" class="text-mute-2 mt-0.5 text-right">{{ FORM_ZONE_LABEL[formZone(hover.tsb)] }}</div>
    </div>
  </div>
</template>

<style scoped>
.fc-tick {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.fc-end {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
</style>
