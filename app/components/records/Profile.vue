<script setup lang="ts">
/**
 * A performance profile drawn from the PR cards: best power by duration for
 * the bike, best pace by distance for the run (and swim). Season is the solid
 * line, all-time the dashed one, so the gap between them reads at a glance.
 */
import type { RecordCard } from '~~/server/services/records/types'
import { fmtPace } from './format'

const props = defineProps<{
  title: string
  kind: 'power' | 'run' | 'swim'
  cards: RecordCard[]
  color: string
  scope: 'season' | 'all-time'
}>()

type Pt = { x: number; label: string; all: number | null; season: number | null }

const pts = computed<Pt[]>(() => {
  const out: Pt[] = []
  for (const c of props.cards) {
    let x: number | null = null
    let conv: (v: number) => number = (v) => v
    if (props.kind === 'power') {
      const m = /^bike-power-(\d+)$/.exec(c.id)
      if (m) x = Number(m[1])
    } else if (c.distanceM && c.id.startsWith(props.kind === 'run' ? 'run-' : 'swim-')) {
      x = c.distanceM
      // seconds for the distance -> seconds per km (run) or per 100 m (swim)
      conv = (v) => (props.kind === 'run' ? (v / c.distanceM!) * 1000 : (v / c.distanceM!) * 100)
    }
    if (x === null) continue
    out.push({
      x,
      label: c.label.replace(/ power$/, ''),
      all: c.allTime ? conv(c.allTime.value) : null,
      season: c.season ? conv(c.season.value) : null,
    })
  }
  return out.sort((a, b) => a.x - b.x)
})

const W = 520
const H = 150
const PAD = { l: 36, r: 40, t: 18, b: 26 }
const geom = computed(() => {
  const p = pts.value
  if (p.length < 2) return null
  const vals = p.flatMap((q) => [q.all, q.season]).filter((v): v is number => v !== null)
  if (!vals.length) return null
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const span = hi - lo || 1
  const invert = props.kind !== 'power' // faster pace = lower number = higher on the chart
  const lx0 = Math.log(p[0]!.x)
  const lx1 = Math.log(p[p.length - 1]!.x)
  const X = (x: number) => PAD.l + ((Math.log(x) - lx0) / (lx1 - lx0 || 1)) * (W - PAD.l - PAD.r)
  const Y = (v: number) => {
    const t = (v - lo) / span
    return PAD.t + (invert ? t : 1 - t) * (H - PAD.t - PAD.b) * 0.92 + 4
  }
  const line = (pick: (q: Pt) => number | null) => {
    let d = ''
    let pen = false
    for (const q of p) {
      const v = pick(q)
      if (v === null) {
        pen = false
        continue
      }
      d += `${pen ? 'L' : 'M'}${X(q.x).toFixed(1)},${Y(v).toFixed(1)} `
      pen = true
    }
    return d
  }
  return { X, Y, all: line((q) => q.all), season: line((q) => q.season) }
})

const fmtVal = (v: number) => (props.kind === 'power' ? `${Math.round(v)} W` : `${fmtPace(v)}${props.kind === 'run' ? '/km' : '/100m'}`)
const showAll = computed(() => props.scope === 'all-time')
</script>

<template>
  <UiCard tight padding="p-4">
    <div class="flex items-baseline justify-between gap-3 mb-1">
      <UiMonoLabel>{{ title }}</UiMonoLabel>
      <span class="flex items-center gap-3 text-[10.5px] font-mono uppercase tracking-mono text-mute-2">
        <span class="flex items-center gap-1.5"><span class="inline-block w-4 h-[2px] rounded" :style="{ background: color }" />season</span>
        <span class="flex items-center gap-1.5"><span class="inline-block w-4 border-t-2 border-dashed" :style="{ borderColor: color, opacity: 0.55 }" />all-time</span>
      </span>
    </div>
    <svg v-if="geom" :viewBox="`0 0 ${W} ${H}`" class="w-full h-auto" role="img" :aria-label="`${title}: ${pts.map((q) => `${q.label} ${q.season !== null ? fmtVal(q.season) : 'none'}`).join(', ')}`">
      <path v-if="geom.all" :d="geom.all" fill="none" :stroke="color" stroke-width="2" stroke-dasharray="5,4" stroke-linecap="round" :opacity="showAll ? 0.9 : 0.5" />
      <path v-if="geom.season" :d="geom.season" fill="none" :stroke="color" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" :opacity="showAll ? 0.5 : 1" />
      <g v-for="q in pts" :key="q.x">
        <circle v-if="q.season !== null" :cx="geom.X(q.x)" :cy="geom.Y(q.season)" r="3.6" :fill="color" />
        <circle v-if="q.all !== null && q.all !== q.season" :cx="geom.X(q.x)" :cy="geom.Y(q.all)" r="3" fill="var(--surface)" :stroke="color" stroke-width="1.6" />
        <text :x="geom.X(q.x)" :y="H - 8" text-anchor="middle" fill="var(--mute-2)" style="font-family: 'JetBrains Mono', monospace; font-size: 9px">{{ q.label }}</text>
        <text
          v-if="(showAll ? q.all : q.season) !== null"
          :x="geom.X(q.x)"
          :y="geom.Y((showAll ? q.all : q.season)!) - 9"
          text-anchor="middle"
          fill="var(--ink)"
          style="font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700"
        >{{ fmtVal((showAll ? q.all : q.season)!) }}</text>
      </g>
    </svg>
    <p v-else class="text-[12px] text-mute py-6 text-center">Not enough bests yet.</p>
  </UiCard>
</template>
