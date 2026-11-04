<script setup lang="ts">
import { fmtDay, fmtMonth, type SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
const f = computed(() => d.value.fitness!)
const gid = `wr-mtn-${useId()}`

const W = 912
const H = 560
const t0 = computed(() => Date.parse(`${f.value.weekly[0]!.date}T00:00:00Z`))
const t1 = computed(() => Date.parse(`${f.value.weekly[f.value.weekly.length - 1]!.date}T00:00:00Z`))
const xOf = (iso: string) => ((Date.parse(`${iso}T00:00:00Z`) - t0.value) / Math.max(1, t1.value - t0.value)) * W
const maxCtl = computed(() => Math.max(...f.value.weekly.map((p) => p.ctl)) * 1.22)
const yOf = (v: number) => H - (v / maxCtl.value) * (H - 40)

function smooth(vals: number[], win: number): number[] {
  return vals.map((_, i) => {
    let s = 0
    let n = 0
    for (let k = -win; k <= win; k++) {
      const v = vals[i + k]
      if (v !== undefined) {
        s += v
        n++
      }
    }
    return s / n
  })
}
/** Catmull-Rom → cubic bezier through the points. */
function ridge(pts: Array<[number, number]>): string {
  let p = `M${pts[0]![0].toFixed(1)},${pts[0]![1].toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i - 1] ?? pts[i]!
    const b = pts[i]!
    const c = pts[i + 1]!
    const e = pts[i + 2] ?? c
    const c1: [number, number] = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6]
    const c2: [number, number] = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6]
    p += `C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${c[0].toFixed(1)},${c[1].toFixed(1)}`
  }
  return p
}
const vals = computed(() => f.value.weekly.map((p) => p.ctl))
const front = computed(() => f.value.weekly.map((p, i) => [xOf(p.date), yOf(vals.value[i]!)] as [number, number]))
const mid = computed(() => smooth(vals.value, 3).map((v, i) => [front.value[i]![0], yOf(v * 0.78) - 70] as [number, number]))
const back = computed(() => smooth(vals.value, 7).map((v, i) => [front.value[i]![0], yOf(v * 0.6) - 150] as [number, number]))
const area = (pts: Array<[number, number]>) => `${ridge(pts)}L${pts[pts.length - 1]![0]},${H}L${pts[0]![0]},${H}Z`

const peakX = computed(() => xOf(f.value.peakDate))
const peakY = computed(() => yOf(f.value.peakCtl))
const peakLeft = computed(() => peakX.value > W * 0.62)
function ridgeY(iso: string): number {
  const x = xOf(iso)
  const pts = front.value
  for (let i = 0; i < pts.length - 1; i++) {
    if (x >= pts[i]![0] && x <= pts[i + 1]![0]) {
      const k = (x - pts[i]![0]) / Math.max(1, pts[i + 1]![0] - pts[i]![0])
      return pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * k
    }
  }
  return pts[pts.length - 1]![1]
}
const flags = computed(() =>
  (d.value.races ?? [])
    .filter((r) => r.date >= f.value.weekly[0]!.date && r.date <= f.value.weekly[f.value.weekly.length - 1]!.date)
    .map((r, i) => ({ ...r, n: i + 1, x: xOf(r.date), y: ridgeY(r.date) })),
)
const months = computed(() => {
  const out: Array<{ x: number; m: string }> = []
  const start = new Date(t0.value)
  for (let i = 0; i < 14; i++) {
    const t = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1)
    if (t > t1.value) break
    if (t >= t0.value - 20 * 86_400_000) out.push({ x: Math.max(0, ((t - t0.value) / (t1.value - t0.value)) * W), m: fmtMonth(new Date(t).toISOString().slice(0, 10)) })
  }
  return out
})
</script>

<template>
  <WrappedFrame tone="ink" tint="accent" label="Your fitness" :year="d.year" :seed="21" :cx="300" :cy="700">
    <h2 class="font-display font-extrabold text-[98px] leading-[0.92] tracking-[-0.03em] wr-in" style="--i: 1">
      Your season,<br /><span class="text-accent">a mountain range.</span>
    </h2>
    <div class="relative mt-[56px] wr-in" style="--i: 3">
      <svg :viewBox="`0 -90 ${W} ${H + 130}`" :width="W" :height="H + 130" class="overflow-visible" role="img" :aria-label="`Fitness rose from ${Math.round(f.startCtl)} to a peak of ${Math.round(f.peakCtl)}`">
        <defs>
          <linearGradient :id="gid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="rgb(var(--c-accent))" stop-opacity="0.98" />
            <stop offset="1" stop-color="rgb(var(--c-accent))" stop-opacity="0.14" />
          </linearGradient>
        </defs>
        <path :d="area(back)" fill="rgb(var(--c-bg) / 0.07)" />
        <path :d="area(mid)" fill="rgb(var(--c-bg) / 0.13)" />
        <path :d="area(front)" :fill="`url(#${gid})`" />
        <path :d="ridge(front)" fill="none" stroke="rgb(var(--c-bg))" stroke-width="5" stroke-linejoin="round" pathLength="1" class="wr-draw" style="--i: 3" />
        <line x1="0" :x2="W" :y1="H" :y2="H" stroke="rgb(var(--c-bg) / 0.4)" stroke-width="2" />
        <g v-for="m in months" :key="m.m + m.x" class="font-mono" fill="rgb(var(--c-bg) / 0.6)" font-size="22" letter-spacing="2">
          <text :x="m.x" :y="H + 40" text-anchor="start">{{ m.m.toUpperCase() }}</text>
        </g>
        <!-- race flags -->
        <g v-for="fl in flags" :key="fl.date + fl.name">
          <line :x1="fl.x" :x2="fl.x" :y1="fl.y" :y2="fl.y - 78" stroke="rgb(var(--c-bg))" stroke-width="4" />
          <path :d="`M${fl.x},${fl.y - 78}l46,16l-46,16z`" fill="rgb(var(--c-warn))" />
          <text :x="fl.x + 14" :y="fl.y - 99" class="font-mono" font-size="26" font-weight="700" fill="rgb(var(--c-bg))">{{ fl.n }}</text>
        </g>
        <!-- peak -->
        <g>
          <circle :cx="peakX" :cy="peakY" r="14" fill="rgb(var(--c-bg))" />
          <circle :cx="peakX" :cy="peakY" r="30" fill="none" stroke="rgb(var(--c-bg) / 0.5)" stroke-width="3" />
          <line :x1="peakX" :x2="peakX" :y1="peakY - 34" :y2="peakY - 86" stroke="rgb(var(--c-bg) / 0.6)" stroke-width="3" />
          <text :x="peakX" :y="peakY - 150" :text-anchor="peakLeft ? 'end' : 'start'" class="font-display" font-size="76" font-weight="800" fill="rgb(var(--c-bg))">CTL {{ Math.round(f.peakCtl) }}</text>
          <text :x="peakX" :y="peakY - 108" :text-anchor="peakLeft ? 'end' : 'start'" class="font-mono" font-size="26" letter-spacing="3" fill="rgb(var(--c-bg) / 0.75)">PEAK · {{ fmtDay(f.peakDate).toUpperCase() }}</text>
        </g>
      </svg>
    </div>
    <ul v-if="flags.length" class="mt-[18px] flex flex-wrap gap-x-[36px] gap-y-[10px] font-mono text-[26px] text-bg/80 wr-in" style="--i: 5">
      <li v-for="fl in flags" :key="fl.date + fl.name" class="flex items-center gap-[12px]">
        <svg viewBox="0 0 20 20" width="22" height="22"><path d="M3,2v17M3,3l14,5l-14,5z" fill="rgb(var(--c-warn))" stroke="rgb(var(--c-warn))" stroke-width="2" /></svg>
        <span class="font-semibold">{{ fl.n }}</span> {{ fl.name }}
      </li>
    </ul>
    <dl class="mt-[40px] grid grid-cols-3 gap-[28px] border-t-[3px] border-bg/25 pt-[30px] wr-in" style="--i: 6">
      <div>
        <dt class="font-mono text-[24px] uppercase tracking-[0.2em] text-bg/60">Started</dt>
        <dd class="font-display font-extrabold text-[104px] leading-none mt-[8px] tnum"><WrappedCount :value="f.startCtl" /></dd>
      </div>
      <div>
        <dt class="font-mono text-[24px] uppercase tracking-[0.2em] text-bg/60">Peak</dt>
        <dd class="font-display font-extrabold text-[104px] leading-none mt-[8px] text-accent tnum"><WrappedCount :value="f.peakCtl" /></dd>
      </div>
      <div>
        <dt class="font-mono text-[24px] uppercase tracking-[0.2em] text-bg/60">Now</dt>
        <dd class="font-display font-extrabold text-[104px] leading-none mt-[8px] tnum"><WrappedCount :value="f.endCtl" /></dd>
      </div>
    </dl>
  </WrappedFrame>
</template>
