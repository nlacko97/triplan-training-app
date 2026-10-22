<script setup lang="ts">
/**
 * Recovery vs load — plots accumulated fatigue (ATL) against readiness so the
 * athlete can see whether recovery is tracking training. This is the bridge
 * between the Health and Stats surfaces: load up → readiness should dip, then
 * rebound as fatigue clears.
 */
type Row = { date: string; atl: number | null; readiness: number | null }
const props = defineProps<{ rows: Row[] }>()

const W = 600
const H = 156
const PAD_L = 28
const PAD_R = 30
const PAD_T = 12
const PAD_B = 22
const PLOT_H = H - PAD_T - PAD_B

const model = computed(() => {
  const rows = props.rows.slice(-35)
  const withAtl = rows.filter((r) => r.atl !== null)
  if (withAtl.length < 4) return null
  const n = rows.length
  const xOf = (i: number) => PAD_L + (n === 1 ? (W - PAD_L - PAD_R) / 2 : ((W - PAD_L - PAD_R) * i) / (n - 1))

  const atlMax = Math.max(1, ...withAtl.map((r) => r.atl!)) * 1.2
  const atlY = (v: number) => PAD_T + PLOT_H - (v / atlMax) * PLOT_H
  const rY = (v: number) => PAD_T + PLOT_H - (v / 100) * PLOT_H // readiness 0..100

  const pts = rows.map((r, i) => ({ ...r, x: xOf(i), yAtl: r.atl !== null ? atlY(r.atl) : null, yR: r.readiness !== null ? rY(r.readiness) : null }))
  const atlPts = pts.filter((p) => p.yAtl !== null) as Array<{ x: number; yAtl: number }>
  const atlLine = atlPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.yAtl.toFixed(1)}`).join(' ')
  const atlArea = atlPts.length
    ? `${atlLine} L${atlPts[atlPts.length - 1]!.x.toFixed(1)},${PAD_T + PLOT_H} L${atlPts[0]!.x.toFixed(1)},${PAD_T + PLOT_H} Z`
    : ''
  const rPts = pts.filter((p) => p.yR !== null) as Array<{ x: number; yR: number }>
  const rLine = rPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.yR.toFixed(1)}`).join(' ')

  const labels = pts.filter((_, i) => i % Math.max(1, Math.ceil(n / 4)) === 0 || i === n - 1).map((p, idx, arr) => ({
    x: p.x,
    anchor: idx === 0 ? 'start' : idx === arr.length - 1 ? 'end' : 'middle',
    label: new Date(`${p.date}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }),
  }))
  const rTicks = [25, 50, 75].map((v) => ({ v, y: rY(v) }))
  return { atlLine, atlArea, rLine, labels, rTicks }
})
</script>

<template>
  <UiCard padding="p-5 md:p-6">
    <div class="flex items-start justify-between gap-3 mb-4 flex-wrap">
      <UiMonoLabel>Recovery vs load</UiMonoLabel>
      <div class="flex items-center gap-3 text-[11px] font-mono uppercase tracking-mono text-mute">
        <span class="flex items-center gap-1.5"><span class="w-3 h-[6px] inline-block rounded-sm bg-ink/15" />Fatigue · ATL</span>
        <span class="flex items-center gap-1.5"><span class="w-3 h-[2.5px] bg-sport-swim inline-block rounded" />Readiness</span>
      </div>
    </div>

    <div v-if="model">
      <svg :viewBox="`0 0 ${W} ${H}`" class="w-full h-auto">
        <defs>
          <linearGradient id="rl-atl" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stop-color="var(--ink)" stop-opacity="0.14" />
            <stop offset="100%" stop-color="var(--ink)" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        <line v-for="t in model.rTicks" :key="t.v" :x1="PAD_L" :x2="W - PAD_R" :y1="t.y" :y2="t.y" stroke="var(--line)" stroke-width="1" stroke-dasharray="2,4" />
        <text v-for="t in model.rTicks" :key="`t${t.v}`" :x="W - PAD_R + 5" :y="t.y + 3" text-anchor="start" fill="var(--mute-2)" style="font-family: 'JetBrains Mono', monospace; font-size: 8px">{{ t.v }}</text>
        <path :d="model.atlArea" fill="url(#rl-atl)" />
        <path :d="model.atlLine" fill="none" stroke="var(--ink)" stroke-width="1.5" stroke-opacity="0.5" stroke-linecap="round" stroke-linejoin="round" />
        <path :d="model.rLine" fill="none" stroke="var(--sport-swim)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
        <text v-for="(l, i) in model.labels" :key="i" :x="l.x" :y="H - 6" :text-anchor="l.anchor" fill="var(--mute-2)" style="font-family: 'JetBrains Mono', monospace; font-size: 8px">{{ l.label }}</text>
      </svg>
      <p class="text-[11.5px] text-mute leading-snug mt-2">
        Readiness should dip as fatigue climbs, then rebound on easy days. A readiness line that keeps falling while ATL stays high is your cue to back off.
      </p>
    </div>
    <div v-else class="py-8 text-center text-[12px] font-mono uppercase tracking-mono text-mute-2">
      Sync activities + wellness to overlay recovery against load
    </div>
  </UiCard>
</template>
