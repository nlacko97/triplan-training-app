<script setup lang="ts">
/**
 * Form curve — the marquee TrainingPeaks-grade read, dual-axis.
 *   - CTL (fitness) as a confident filled line on the left axis
 *   - ATL (fatigue) as a dashed line sharing the left axis
 *   - TSB (form) on the right axis with a zero reference + fresh/fatigued tints
 *
 * Adds a synchronized hover crosshair that reads out CTL/ATL/TSB + date — the
 * same scrub interaction the activity stream charts use. Replaces the old
 * three-option scaffold.
 */
type FormPoint = { date: string; atl: number | null; ctl: number | null; tsb: number | null; load: number }
const props = defineProps<{ form: FormPoint[] }>()

const W = 640
const PAD_L = 32
const PAD_R = 38
const PAD_T = 14
const PLOT_H = 150
const PLOT_BOTTOM = PAD_T + PLOT_H
const X_LABEL_H = 18
const TOTAL_H = PLOT_BOTTOM + X_LABEL_H

const TSB_MAX = 30
const TSB_MIN = -40
const tsbY = (v: number) => {
  const c = Math.max(TSB_MIN, Math.min(TSB_MAX, v))
  return PLOT_BOTTOM - ((c - TSB_MIN) / (TSB_MAX - TSB_MIN)) * PLOT_H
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

const chart = computed(() => {
  const pts = props.form.filter((p) => p.ctl !== null || p.atl !== null)
  if (pts.length === 0) return null
  const innerW = W - PAD_L - PAD_R
  const xStep = pts.length > 1 ? innerW / (pts.length - 1) : 0
  const ctls = pts.filter((p) => p.ctl !== null).map((p) => p.ctl!)
  const atls = pts.filter((p) => p.atl !== null).map((p) => p.atl!)
  const all = [...ctls, ...atls]
  const lo = Math.min(...all)
  const hi = Math.max(...all)
  const pad = (hi - lo) * 0.12 || 5
  const yLo = Math.max(0, lo - pad)
  const yHi = hi + pad
  const fy = (v: number) => PLOT_BOTTOM - ((v - yLo) / (yHi - yLo)) * PLOT_H

  const P = pts.map((p, i) => ({
    x: PAD_L + xStep * i,
    ctl: p.ctl,
    atl: p.atl,
    tsb: p.tsb,
    date: p.date,
    yCtl: fy(p.ctl ?? lo),
    yAtl: fy(p.atl ?? lo),
    yTsb: p.tsb !== null ? tsbY(p.tsb) : null,
  }))
  const ctlLine = smooth(P.filter((p) => p.ctl !== null).map((p) => ({ x: p.x, y: p.yCtl })))
  const atlLine = smooth(P.filter((p) => p.atl !== null).map((p) => ({ x: p.x, y: p.yAtl })))
  const ctlArea = ctlLine ? `${ctlLine} L${P[P.length - 1]!.x},${PLOT_BOTTOM} L${P[0]!.x},${PLOT_BOTTOM} Z` : ''
  const tsbLine = smooth(P.filter((p) => p.yTsb !== null).map((p) => ({ x: p.x, y: p.yTsb! })))

  const leftTicks = [yHi, (yHi + yLo) / 2, yLo].map((v) => ({ v: Math.round(v), y: fy(v) }))
  const rightTicks = [20, 0, -20, -40].map((v) => ({ v, y: tsbY(v) }))

  const labelStep = Math.max(1, Math.ceil(pts.length / 5))
  const xLabels = P.filter((_, i) => i % labelStep === 0 || i === pts.length - 1).map((p, idx, arr) => ({
    x: p.x,
    anchor: p.x <= PAD_L + 2 ? 'start' : idx === arr.length - 1 ? 'end' : 'middle',
    label: new Date(`${p.date}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }),
  }))
  return {
    P,
    ctlLine,
    atlLine,
    ctlArea,
    tsbLine,
    leftTicks,
    rightTicks,
    xLabels,
    zeroY: tsbY(0),
    freshTop: tsbY(TSB_MAX),
    riskBottom: tsbY(TSB_MIN),
  }
})

const hoverIdx = ref<number | null>(null)
function onMove(evt: MouseEvent) {
  const c = chart.value
  if (!c) return
  const r = (evt.currentTarget as SVGElement).getBoundingClientRect()
  const x = ((evt.clientX - r.left) / r.width) * W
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
const hover = computed(() => (hoverIdx.value !== null && chart.value ? chart.value.P[hoverIdx.value] ?? null : null))
const hoverLeftPct = computed(() => (hover.value ? (hover.value.x / W) * 100 : 50))
</script>

<template>
  <div v-if="!chart" class="py-10 text-center text-[12px] font-mono uppercase tracking-mono text-mute-2">
    No form data yet
  </div>
  <div v-else class="relative">
    <div class="flex items-center gap-4 mb-2 text-[11px] font-mono uppercase tracking-mono flex-wrap">
      <span class="flex items-center gap-1.5"><span class="w-3 h-[3px] bg-ink inline-block rounded" /><span class="text-mute">Fitness · CTL</span></span>
      <span class="flex items-center gap-1.5"><span class="w-3 h-0 inline-block border-t-2 border-dashed border-accent" /><span class="text-mute">Fatigue · ATL</span></span>
      <span class="flex items-center gap-1.5"><span class="w-3 h-[2px] bg-sport-swim inline-block rounded" /><span class="text-mute">Form · TSB (right)</span></span>
    </div>
    <svg
      :viewBox="`0 0 ${W} ${TOTAL_H}`"
      class="w-full h-auto cursor-crosshair"
      @mousemove="onMove"
      @mouseleave="hoverIdx = null"
    >
      <defs>
        <linearGradient id="fc-ctl" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stop-color="var(--ink)" stop-opacity="0.16" />
          <stop offset="100%" stop-color="var(--ink)" stop-opacity="0.015" />
        </linearGradient>
      </defs>

      <!-- Fresh (above 0) vs fatigued (below 0) tints -->
      <rect :x="PAD_L" :y="chart.freshTop" :width="W - PAD_L - PAD_R" :height="chart.zeroY - chart.freshTop" fill="var(--positive)" fill-opacity="0.045" />
      <rect :x="PAD_L" :y="chart.zeroY" :width="W - PAD_L - PAD_R" :height="chart.riskBottom - chart.zeroY" fill="var(--danger)" fill-opacity="0.06" />

      <line v-for="t in chart.leftTicks" :key="`l${t.v}`" :x1="PAD_L" :x2="W - PAD_R" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" stroke-dasharray="2,4" />
      <text v-for="t in chart.leftTicks" :key="`ll${t.v}`" :x="PAD_L - 6" :y="t.y + 3" text-anchor="end" fill="var(--mute-2)" style="font-family: 'JetBrains Mono', monospace; font-size: 8px">{{ t.v }}</text>

      <text v-for="t in chart.rightTicks" :key="`r${t.v}`" :x="W - PAD_R + 6" :y="t.y + 3" text-anchor="start" :fill="t.v === 0 ? 'var(--mute)' : 'var(--mute-2)'" style="font-family: 'JetBrains Mono', monospace; font-size: 8px">{{ t.v > 0 ? '+' + t.v : t.v }}</text>
      <line :x1="PAD_L" :x2="W - PAD_R" :y1="chart.zeroY" :y2="chart.zeroY" stroke="var(--mute)" stroke-width="0.75" stroke-dasharray="3,3" opacity="0.5" />

      <path :d="chart.ctlArea" fill="url(#fc-ctl)" />
      <path :d="chart.atlLine" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="5,3" />
      <path :d="chart.ctlLine" fill="none" stroke="var(--ink)" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />
      <path :d="chart.tsbLine" fill="none" stroke="var(--sport-swim)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />

      <!-- Hover crosshair -->
      <template v-if="hover">
        <line :x1="hover.x" :x2="hover.x" :y1="PAD_T" :y2="PLOT_BOTTOM" stroke="var(--ink)" stroke-width="1" stroke-dasharray="2,2" opacity="0.25" />
        <circle :cx="hover.x" :cy="hover.yCtl" r="3.5" fill="var(--ink)" />
        <circle :cx="hover.x" :cy="hover.yAtl" r="3" fill="var(--accent)" />
        <circle v-if="hover.yTsb !== null" :cx="hover.x" :cy="hover.yTsb" r="3" fill="var(--sport-swim)" />
      </template>

      <text v-for="(l, i) in chart.xLabels" :key="`x${i}`" :x="l.x" :y="TOTAL_H - 4" :text-anchor="l.anchor" fill="var(--mute-2)" style="font-family: 'JetBrains Mono', monospace; font-size: 8px">{{ l.label }}</text>
    </svg>

    <!-- Floating readout -->
    <div
      v-if="hover"
      class="absolute top-6 card-tight shadow-lift px-3 py-2 text-[11px] font-mono leading-tight pointer-events-none min-w-[132px] -translate-x-1/2"
      :style="{ left: `${Math.min(86, Math.max(14, hoverLeftPct))}%` }"
    >
      <div class="text-mute uppercase tracking-mono mb-1.5">
        {{ new Date(`${hover.date}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: '2-digit' }) }}
      </div>
      <div class="flex justify-between gap-4">
        <span class="text-mute">Fitness</span><span class="text-ink font-bold tnum">{{ hover.ctl?.toFixed(1) ?? '—' }}</span>
      </div>
      <div class="flex justify-between gap-4 mt-0.5">
        <span class="text-mute">Fatigue</span><span class="text-accent font-bold tnum">{{ hover.atl?.toFixed(1) ?? '—' }}</span>
      </div>
      <div class="flex justify-between gap-4 mt-0.5 pt-1 border-t border-line/70">
        <span class="text-mute">Form</span>
        <span class="font-bold tnum" :class="(hover.tsb ?? 0) >= 0 ? 'text-positive' : 'text-warn'">
          {{ hover.tsb !== null ? (hover.tsb > 0 ? '+' : '') + hover.tsb.toFixed(1) : '—' }}
        </span>
      </div>
    </div>
  </div>
</template>
